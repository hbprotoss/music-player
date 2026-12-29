import { computed, Text } from "nsh";
import { t } from "../theme";

export function splitHighlight(text: string, query: string): { text: string; hit: boolean }[] {
  const q = query.trim().toLowerCase();
  if (!q) return [{ text, hit: false }];
  const lower = text.toLowerCase();
  const out: { text: string; hit: boolean }[] = [];
  let i = 0;
  while (i < text.length) {
    const j = lower.indexOf(q, i);
    if (j === -1) {
      out.push({ text: text.slice(i), hit: false });
      break;
    }
    if (j > i) out.push({ text: text.slice(i, j), hit: false });
    out.push({ text: text.slice(j, j + q.length), hit: true });
    i = j + q.length;
  }
  return out;
}

/** 搜索结果命中高亮：返回一组文本片段（嵌套在父级 <Text> 内即为 span） */
export function Highlight(props: { text: string; query?: string }) {
  const parts = computed(() => splitHighlight(props.text, props.query ?? ""));
  return (
    <Each of={parts()} key="index">
      {(part) => (
        <Text style={part().hit ? { color: t().accent, fontWeight: 700 } : undefined}>
          {part().text}
        </Text>
      )}
    </Each>
  );
}
