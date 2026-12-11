// Which view a module should render.
//
// The issue view hands the app both `issue` and `project` in its context, so the
// issue has to win: checking `project` first put the whole project page inside the
// issue panel's sidebar.
export function pickView(extension) {
  const ext = extension || {};
  if (ext.issue && ext.issue.key) return { kind: 'issue', key: ext.issue.key };
  if (ext.project && ext.project.key) return { kind: 'project', key: ext.project.key };
  return { kind: 'issue', key: null };
}
