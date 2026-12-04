import { BookOpen, Code, Compass, Cpu, Database, FlaskConical, Layers, Leaf, Lightbulb, Palette, Rocket, Wrench } from "lucide-react";
import type { KnowledgeProject } from "../../lib/api";

export const spaceIconGroups = [
  { label: "知识与研究", icons: {
    code: { label: "代码", Icon: Code },
    book: { label: "书本", Icon: BookOpen },
    flask: { label: "实验", Icon: FlaskConical },
    database: { label: "数据库", Icon: Database },
  } },
  { label: "项目与工程", icons: {
    cpu: { label: "芯片", Icon: Cpu },
    wrench: { label: "工具", Icon: Wrench },
    rocket: { label: "火箭", Icon: Rocket },
    layers: { label: "层叠", Icon: Layers },
  } },
  { label: "创意与探索", icons: {
    leaf: { label: "叶片", Icon: Leaf },
    compass: { label: "罗盘", Icon: Compass },
    lightbulb: { label: "灵感", Icon: Lightbulb },
    palette: { label: "调色盘", Icon: Palette },
  } },
];

const presets = new Map(spaceIconGroups.flatMap(({ icons }) => Object.entries(icons)));

export function SpaceIcon({ name, kind, icon, size = 18 }: Pick<KnowledgeProject, "name" | "kind" | "icon"> & { size?: number }) {
  if (icon?.startsWith("png:") && icon.length <= 6004 && /^[A-Za-z0-9+/]+={0,2}$/.test(icon.slice(4))) {
    return <img className="shrink-0 object-contain" src={`data:image/png;base64,${icon.slice(4)}`} width={size} height={size} alt="" decoding="async" />;
  }
  let hash = 2166136261;
  for (const char of name.toLowerCase()) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  const defaults = Object.values(spaceIconGroups[kind === "project" ? 1 : 0].icons);
  const Icon = (icon ? presets.get(icon)?.Icon : undefined) ?? defaults[(hash >>> 0) % defaults.length].Icon;
  return <Icon size={size} aria-hidden="true" />;
}
