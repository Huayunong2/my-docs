import { useLayoutEffect, useMemo, useRef } from "react";
import { Group, Panel, Separator, useGroupRef, type Layout } from "react-resizable-panels";
import { readLocalStorage, writeLocalStorage } from "../../lib/storage";
import { getServerUrl } from "../../lib/api";
import type { SplitProps } from "./ResponsiveSplit";

function readLayout(key: string): Layout | undefined {
  try {
    const value = JSON.parse(readLocalStorage(key) || "null");
    if (value && Number.isFinite(value.first) && Number.isFinite(value.second) &&
      value.first > 0 && value.second > 0 && Math.abs(value.first + value.second - 100) < .1)
      return value;
  } catch { /* Use the default proportions for damaged preferences. */ }
}

export default function WorkbenchSplit({ workspace, first, second, single }: SplitProps) {
  const key = `reading-layout:${encodeURIComponent(getServerUrl())}:${workspace}`;
  const initial = useMemo(() => readLayout(key), [key]);
  const preferred = useRef(initial);
  const group = useGroupRef();
  const knowledge = workspace !== "today";

  // Keep both panel ancestors stable. A temporary single pane must never replace the user's split.
  useLayoutEffect(() => {
    if (knowledge) return;
    const layout = single
      ? { first: single === "first" ? 100 : 0, second: single === "first" ? 0 : 100 }
      : preferred.current ?? { first: 53, second: 47 };
    group.current?.setLayout(layout);
  }, [group, knowledge, single]);

  return (
    <Group key={key} className="workbench-split" id={`${workspace}-split`} groupRef={group}
      orientation="horizontal" defaultLayout={initial} disabled={!!single}
      onLayoutChanged={(next, meta) => {
        if (single || !meta.isUserInteraction) return;
        preferred.current = meta.requestedLayout || next;
        writeLocalStorage(key, JSON.stringify(preferred.current));
      }}>
      <Panel id="first" defaultSize={knowledge ? "28%" : "53%"}
        minSize={single ? 0 : knowledge ? 260 : 320} maxSize={knowledge ? 360 : undefined}
        className="workbench-split-pane" inert={single === "second"}>
        {first}
      </Panel>
      <Separator className="workbench-separator" hidden={!!single} disabled={!!single}
        aria-label={workspace === "profile" ? "调整经历列表与详情宽度" : knowledge ? "调整知识列表与阅读区宽度" : "调整编辑与预览区宽度"}>
        <span aria-hidden="true"/>
      </Separator>
      <Panel id="second" minSize={single ? 0 : knowledge ? 480 : 320}
        className="workbench-split-pane" inert={single === "first"}>
        {second}
      </Panel>
    </Group>
  );
}
