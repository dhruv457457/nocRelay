import { access } from "./atlassian";
import { guideReviewIds } from "./store";
type Metric = {
  page: string;
  version: number;
  step: string;
  skill: string;
  equipment: string;
  assessed: number;
  failures: number;
  skipped: number;
  blocked: number;
  cases: string[];
};
export async function guideReview(project: string, actor: string) {
  const candidates = await guideReviewIds(project);
  const aggregate = new Map<string, Metric>();
  let omitted = 0;
  for (let i = 0; i < Math.min(candidates.length, 25); i += 5) {
    const group = await Promise.allSettled(
      candidates.slice(i, Math.min(i + 5, 25)).map((id) => access(id, actor)),
    );
    for (const result of group) {
      if (result.status === "rejected") {
        omitted++;
        continue;
      }
      const { s, issue } = result.value;
      if (s.project !== project || !s.alarm) continue;
      const p = s.investigation?.procedure;
      if (!p) continue;
      const outcomes = new Set([
        ...p.passed,
        ...Object.keys(p.failures).map((key) => key.slice(5)),
        ...(p.skipped ?? []),
        ...Object.keys(p.blocked ?? {}).map((key) => key.slice(5)),
      ]);
      for (const step of outcomes) {
        const { equipment, skill } = s.alarm;
        const key = JSON.stringify([
          p.pageId,
          p.version,
          step,
          equipment,
          skill,
        ]);
        const entry = aggregate.get(key) ?? {
          page: p.pageId,
          version: p.version,
          step,
          skill,
          equipment,
          assessed: 0,
          failures: 0,
          skipped: 0,
          blocked: 0,
          cases: [],
        };
        entry.assessed++;
        if (p.failures["step:" + step]) entry.failures++;
        if (p.skipped?.includes(step)) entry.skipped++;
        if (p.blocked?.["step:" + step]) entry.blocked++;
        if (
          entry.cases.length < 6 &&
          (p.failures["step:" + step] ||
            p.skipped?.includes(step) ||
            p.blocked?.["step:" + step])
        )
          entry.cases.push(issue.key);
        aggregate.set(key, entry);
      }
    }
  }
  const candidatesForReview = [...aggregate.values()].filter(
    (metric) =>
      metric.assessed >= 2 &&
      (metric.failures >= 2 || metric.skipped >= 2 || metric.blocked >= 2),
  );
  candidatesForReview.sort(
    (a, b) =>
      b.failures + b.skipped + b.blocked - a.failures - a.skipped - a.blocked ||
      b.assessed - a.assessed ||
      a.step.localeCompare(b.step),
  );
  return {
    recommendations: candidatesForReview.slice(0, 12),
    sample: candidates.length - Number(candidates.length > 25) - omitted,
    partial: candidates.length > 25 || omitted > 0,
  };
}
