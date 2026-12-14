// Transfer bytes only. The destination must still be checked and committed over MCP.
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { Readable, Transform } from "node:stream";

function endpoint(alias, id) {
  if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(alias ?? "") || !/^[a-f0-9-]{36}$/.test(id ?? "")) {
    throw Error("请检查实例别名和迁移任务 ID");
  }
  const key = "DAILY_SUMMARY_MCP_" + alias.toUpperCase();
  const raw = process.env[key + "_URL"];
  const token = process.env[key + "_TOKEN"];
  if (!raw || !token) throw Error("请配置 " + key + "_URL 和 " + key + "_TOKEN");
  const url = URL.parse(raw);
  if (
    !url ||
    url.username ||
    url.password ||
    raw.includes("?") ||
    raw.includes("#") ||
    !url.pathname.endsWith("/api/mcp") ||
    !["http:", "https:"].includes(url.protocol)
  ) {
    throw Error("请使用以 /api/mcp 结尾的 HTTP 或 HTTPS 地址，不含账号、查询参数或片段");
  }
  if (url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    console.error(alias + " 使用 HTTP，令牌和迁移包将明文传输。仅限受控网络，公网请使用 HTTPS。");
  }
  return { url: url.href + "/transfers/" + id, headers: { Authorization: "Bearer " + token } };
}
async function relay() {
  const { values: q } = parseArgs({
    options: Object.fromEntries(
      ["to", "import", "from", "export", "file"].map((k) => [k, { type: "string" }]),
    ),
  });
  if (!q.to || !q.import || (q.file ? q.from || q.export : !q.from || !q.export)) {
    throw Error(
      "用法：--to 目标别名 --import 任务ID，另选 --file 本地ZIP 或 --from 来源别名 --export 任务ID",
    );
  }
  const dest = endpoint(q.to, q.import);
  const controller = new AbortController();
  const options = { redirect: "error", signal: controller.signal };
  let stream;
  try {
    if (q.file) stream = createReadStream(q.file);
    else {
      const source = endpoint(q.from, q.export);
      if (source.url.split("/transfers/")[0] === dest.url.split("/transfers/")[0])
        throw Error("来源和目标相同");
      const res = await fetch(source.url, { ...options, headers: source.headers });
      if (!res.ok) throw Error("下载失败，HTTP " + res.status);
      stream = Readable.fromWeb(res.body);
    }
    const hash = createHash("sha256");
    const body = new Transform({
      transform(chunk, _encoding, next) {
        hash.update(chunk);
        next(null, chunk);
      },
    });
    stream.on("error", (err) => body.destroy(err)).pipe(body);
    const res = await fetch(dest.url, {
      ...options,
      method: "PUT",
      duplex: "half",
      headers: { ...dest.headers, "Content-Type": "application/zip" },
      body,
    });
    if (!res.ok) throw Error("上传或预检失败，HTTP " + res.status);
    const data = await res.json();
    if (hash.digest("hex") !== data.sha256) throw Error("文件摘要不匹配，请勿提交");
    console.log(
      JSON.stringify({
        transfer_id: data.transfer_id,
        state: data.state,
        sha256: data.sha256,
        bytes: data.bytes,
      }),
    );
  } finally {
    controller.abort();
    stream?.destroy();
  }
}
relay().catch((error) => {
  console.error(/^[\u4e00-\u9fa5]/.test(error.message) ? error.message : "传输失败，请检查参数、文件和网络");
  process.exitCode = 1;
});
