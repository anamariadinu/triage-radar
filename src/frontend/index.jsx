import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Text, Heading, Stack, Inline, Box, SectionMessage, Spinner, Link, Button, Strong, Lozenge,
} from '@forge/react';
import { invoke, view, rovo } from '@forge/bridge';
import { pickView } from '../lib/view.js';
import { buildAgentRequest } from '../lib/rovo.js';
import { rankSimilar } from '../lib/similarity.js';

// Colour rule, the same in the panel and on the page:
// green = already linked, yellow = a person still has to confirm, red = clearly different.
const statusOf = ({ alreadyLinked, score, threshold }) => {
  if (alreadyLinked) return { appearance: 'success', text: 'Linked' };
  if (typeof threshold === 'number' && score < threshold) return { appearance: 'removed', text: 'Clearly different' };
  // 'inprogress' renders blue in UI Kit; 'moved' is the yellow one.
  return { appearance: 'moved', text: 'Needs a person' };
};

const StatusTag = ({ alreadyLinked, score, threshold }) => {
  const status = statusOf({ alreadyLinked, score, threshold });
  return <Lozenge appearance={status.appearance}>{status.text}</Lozenge>;
};


// What "Mark as duplicate and close" will do, spelled out before it does it. Nothing here
// is written until the person presses the confirm button: the plan comes from a read-only
// call to Jira.
const ClosePlan = ({ data, busy, onConfirm, onCancel }) => {
  const plan = data && data.plan;
  if (!plan) return null;
  return (
    <Box padding="space.100">
      <SectionMessage appearance="warning" title="This changes Jira">
        <Stack space="space.050">
          <Text size="small">
            {`Closes `}<Strong>{plan.closes.key}</Strong>{` as a duplicate of `}
            <Strong>{plan.duplicateOf.key}</Strong>
            {plan.duplicateOf.summary ? ` (${plan.duplicateOf.summary})` : ''}.
          </Text>
          <Text size="small">{`Link: ${plan.link.direction}, type "${plan.link.type}".`}</Text>
          <Text size="small">
            {`Status: ${plan.closes.status || 'now'} -> ${plan.transition.toStatus}, resolution "${plan.resolution.name}".`}
          </Text>
          <Text size="small">{`Comment on ${plan.closes.key}: "${plan.comment}"`}</Text>
          <Text size="small">{`Not touched: ${plan.untouched.join('; ')}.`}</Text>
          <Inline space="space.100">
            <Button appearance="primary" onClick={onConfirm} isDisabled={busy}>
              {`Confirm and close ${plan.closes.key}`}
            </Button>
            <Button appearance="subtle" onClick={onCancel} isDisabled={busy}>
              Cancel
            </Button>
          </Inline>
        </Stack>
      </SectionMessage>
    </Box>
  );
};

const Row = ({ match, issueKey, pending, linked, busy, onAsk, onCancel, onConfirm, threshold, closePlan, onAskClose, onCancelClose, onConfirmClose }) => (
  <Box padding="space.100">
    <Inline space="space.100" alignBlock="center">
      <Link href={`/browse/${match.key}`} openNewTab>{match.key}</Link>
      <Text>{`${Math.round(match.score)}% match`}</Text>
      <StatusTag alreadyLinked={match.alreadyLinked} score={match.score} threshold={threshold} />
      {match.status ? <Text size="small">{`\u00b7 ${match.status}`}</Text> : null}
      {match.ageDays !== null ? <Text size="small">open {match.ageDays}d</Text> : null}
    </Inline>
    <Text>{match.summary}</Text>
    {match.sharedTerms && match.sharedTerms.length ? (
      <Text size="small">shared: {match.sharedTerms.join(', ')}</Text>
    ) : null}
    {(match.onlyHere && match.onlyHere.length) || (match.onlyThere && match.onlyThere.length) ? (
      <Text size="small">
        {`only in ${issueKey}: ${(match.onlyHere || []).join(', ') || 'nothing'} · only in ${match.key}: ${(match.onlyThere || []).join(', ') || 'nothing'}`}
      </Text>
    ) : null}

    {match.alreadyLinked || linked.includes(match.key) ? (
      <Text size="small">Linked as a duplicate.</Text>
    ) : pending === match.key ? (
      <Stack space="space.050">
        <Text size="small">
          Link <Strong>{issueKey}</Strong> as a duplicate of <Strong>{match.key}</Strong>?
        </Text>
        <Inline space="space.100">
          <Button appearance="primary" onClick={() => onConfirm(match.key)} isDisabled={busy}>
            Confirm link
          </Button>
          <Button appearance="subtle" onClick={onCancel} isDisabled={busy}>
            Cancel
          </Button>
        </Inline>
      </Stack>
    ) : closePlan && closePlan.targetKey === match.key ? (
      <ClosePlan
        data={closePlan.data}
        busy={busy}
        onConfirm={() => onConfirmClose(match.key)}
        onCancel={onCancelClose}
      />
    ) : (
      <Inline space="space.100">
        <Button appearance="subtle" onClick={() => onAsk(match.key)} isDisabled={busy}>
          Link as duplicate
        </Button>
        <Button appearance="subtle" onClick={() => onAskClose(match.key)} isDisabled={busy}>
          Mark as duplicate and close
        </Button>
      </Inline>
    )}
  </Box>
);

// The button that hands the question to our own Rovo agent, so nobody has to type
// "@Triage Radar Finder". It only shows when Rovo is actually on for this site.
const useRovoAgent = () => {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let alive = true;
    rovo
      .isEnabled()
      .then((on) => {
        if (alive) setEnabled(Boolean(on));
      })
      .catch(() => {
        if (alive) setEnabled(false);
      });
    return () => {
      alive = false;
    };
  }, []);
  return enabled;
};

const App = () => {
  const [state, setState] = useState({ status: 'loading' });
  const [pending, setPending] = useState(null);
  const [linked, setLinked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [closePlan, setClosePlan] = useState(null);

  const rovoEnabled = useRovoAgent();

  // The panel's confirmation step for "Mark as duplicate and close": first a read-only
  // proposal, shown in full, and only the confirm button writes anything.
  const askClose = useCallback(async (targetKey) => {
    setBusy(true);
    setNotice(null);
    try {
      const data = await invoke('proposeConsolidate', { targetKey });
      if (data && data.status === 'needs_confirmation') {
        setClosePlan({ targetKey, data });
      } else {
        setNotice({
          appearance: data && data.status === 'error' ? 'error' : 'warning',
          text: (data && (data.text || data.error)) || 'Nothing to close.',
        });
      }
    } catch (err) {
      setNotice({ appearance: 'error', text: String(err && err.message ? err.message : err) });
    } finally {
      setBusy(false);
    }
  }, []);

  const confirmClose = useCallback(async (targetKey) => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await invoke('consolidateDuplicate', { targetKey, confirmed: true });
      if (result && (result.status === 'consolidated' || result.status === 'consolidated_no_resolution')) {
        setLinked((keys) => (keys.includes(targetKey) ? keys : [...keys, targetKey]));
        setNotice({
          appearance: result.status === 'consolidated' ? 'success' : 'warning',
          text: result.text,
        });
      } else {
        setNotice({ appearance: 'error', text: (result && (result.text || result.error)) || 'Nothing was closed.' });
      }
    } catch (err) {
      setNotice({ appearance: 'error', text: String(err && err.message ? err.message : err) });
    } finally {
      setClosePlan(null);
      setBusy(false);
    }
  }, []);

  const askAgent = useCallback(async (issueKey) => {
    try {
      await rovo.open(buildAgentRequest(issueKey));
    } catch (err) {
      setNotice({
        appearance: 'error',
        text: `Could not open the Rovo chat: ${String(err && err.message ? err.message : err)}`,
      });
    }
  }, []);

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    setNotice(null);
    try {
      const data = await invoke('getSimilar');
      setState({ status: 'ready', data });
    } catch (err) {
      setState({ status: 'error', message: String(err && err.message ? err.message : err) });
    }
  }, []);

  const confirm = useCallback(async (targetKey) => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await invoke('linkDuplicate', { targetKey, confirmed: true });
      if (result && (result.status === 'linked' || result.status === 'already_linked')) {
        setLinked((keys) => (keys.includes(targetKey) ? keys : [...keys, targetKey]));
        setNotice({ appearance: result.status === 'linked' ? 'success' : 'warning', text: result.text });
      } else {
        setNotice({ appearance: 'error', text: (result && (result.text || result.error)) || 'Nothing was linked.' });
      }
    } catch (err) {
      setNotice({ appearance: 'error', text: String(err && err.message ? err.message : err) });
    } finally {
      setPending(null);
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state.status === 'loading') {
    return (
      <Stack space="space.100">
        <Spinner size="medium" />
        <Text>Scanning this project for similar issues...</Text>
      </Stack>
    );
  }

  if (state.status === 'error') {
    return (
      <SectionMessage appearance="error" title="Could not scan">
        <Text>{state.message}</Text>
      </SectionMessage>
    );
  }

  const { data } = state;
  if (data.error) {
    return (
      <SectionMessage appearance="warning" title="Nothing to scan">
        <Text>{data.error}</Text>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.100">
      <Heading size="small">Triage Radar</Heading>
      <Text size="small">
        {data.matches.length
          ? `${data.matches.length} likely duplicate or related issues, out of ${data.scanned} scanned in ${data.projectKey}.`
          : `No similar issue found in the ${data.scanned} most recent issues of ${data.projectKey}.`}
      </Text>
      {notice ? (
        <SectionMessage appearance={notice.appearance} title={notice.appearance === 'success' ? 'Linked' : 'Not linked'}>
          <Text>{notice.text}</Text>
        </SectionMessage>
      ) : null}
      {data.matches.map((match) => (
        <Row
          key={match.key}
          match={match}
          issueKey={data.issueKey}
          pending={pending}
          linked={linked}
          busy={busy}
          onAsk={setPending}
          onCancel={() => setPending(null)}
          onConfirm={confirm}
          threshold={data.threshold}
          closePlan={closePlan}
          onAskClose={askClose}
          onCancelClose={() => setClosePlan(null)}
          onConfirmClose={confirmClose}
        />
      ))}
      <Inline space="space.100" alignBlock="center">
        <Button appearance="subtle" onClick={load}>Rescan</Button>
        {rovoEnabled ? (
          <Button appearance="subtle" onClick={() => askAgent(data.issueKey)}>
            Ask Triage Radar Finder
          </Button>
        ) : null}
      </Inline>
    </Stack>
  );
};

// Project page: the same engine, grouped. Every number here comes from the same scorer the
// issue panel uses, run over the project's issues page by page, up to MAX_PROJECT_ISSUES
// (1000) or the time budget, whichever comes first. The page says how far it got.
const ClusterCard = ({ cluster, onLink, busy, pending, linked, onCancel, onConfirm, threshold, closePlan, onAskClose, onCancelClose, onConfirmClose }) => (
  <Box padding="space.200">
    <Inline space="space.100" alignBlock="center">
      <Strong>{cluster.size === 2 ? '2 issues, one pair' : `${cluster.size} issues in one group`}</Strong>
      <Text>{`\u00b7 best ${cluster.bestScore}% match`}</Text>
      <StatusTag alreadyLinked={cluster.alreadyLinked} score={cluster.bestScore} threshold={threshold} />
    </Inline>
    {cluster.sharedTerms && cluster.sharedTerms.length ? (
      <Text size="small">{`shared: ${cluster.sharedTerms.join(', ')}`}</Text>
    ) : null}
    {cluster.members.slice(0, 10).map((member) => (
      <Inline key={member.key} space="space.100" alignBlock="center">
        <Link href={`/browse/${member.key}`} openNewTab>{member.key}</Link>
        <Text size="small">{`${member.score}%`}</Text>
        <Text size="small">{member.summary}</Text>
        {(() => {
          const only = cluster.onlyIn
            ? cluster.onlyIn[cluster.pair && member.key === cluster.pair.source ? 'source' : 'target']
            : [];
          return only && only.length ? <Text size="small">{`only in ${member.key}: ${only.join(', ')}`}</Text> : null;
        })()}
      </Inline>
    ))}
    {cluster.members.length > 10 ? (
      <Text size="small">{`and ${cluster.members.length - 10} more issues in this group`}</Text>
    ) : null}
    {cluster.pair ? (
      cluster.alreadyLinked || linked.includes(`${cluster.pair.source}>${cluster.pair.target}`) ? (
        <Text size="small">{`Linked: ${cluster.pair.source} is a duplicate of ${cluster.pair.target}.`}</Text>
      ) : pending === `${cluster.pair.source}>${cluster.pair.target}` ? (
        <Stack space="space.050">
          <Text size="small">
            Link <Strong>{cluster.pair.source}</Strong> as a duplicate of <Strong>{cluster.pair.target}</Strong>?
          </Text>
          <Inline space="space.100">
            <Button appearance="primary" isDisabled={busy} onClick={() => onConfirm(cluster.pair)}>
              Confirm link
            </Button>
            <Button appearance="subtle" isDisabled={busy} onClick={onCancel}>Cancel</Button>
          </Inline>
        </Stack>
      ) : closePlan && closePlan.pair === `${cluster.pair.source}>${cluster.pair.target}` ? (
        <ClosePlan
          data={closePlan.data}
          busy={busy}
          onConfirm={() => onConfirmClose(cluster.pair)}
          onCancel={onCancelClose}
        />
      ) : (
        <Inline space="space.100">
          <Button appearance="subtle" isDisabled={busy} onClick={() => onLink(cluster.pair)}>
            {`Link ${cluster.pair.source} as a duplicate of ${cluster.pair.target}`}
          </Button>
          <Button appearance="subtle" isDisabled={busy} onClick={() => onAskClose(cluster.pair)}>
            {`Mark ${cluster.pair.source} as duplicate and close`}
          </Button>
        </Inline>
      )
    ) : null}
  </Box>
);


// A project with nothing in it yet still has to show what the app does. This is a fixed
// example, labelled as one: no fake issues in their project, no writes, nothing hidden.
// The score and the words are not typed in here: they come from the same engine, run on the
// two sample summaries, so the example cannot drift away from what the app actually does.
const SAMPLE_TEXTS = {
  a: { key: 'SAMPLE-1', summary: 'Login fails after deploy on the checkout page' },
  b: { key: 'SAMPLE-2', summary: 'Login broken after the deploy, checkout page affected' },
};

const SAMPLE = (() => {
  const [match] = rankSimilar(SAMPLE_TEXTS.a, [SAMPLE_TEXTS.b], { limit: 1, minScore: 0 });
  return {
    a: SAMPLE_TEXTS.a,
    b: SAMPLE_TEXTS.b,
    score: Math.round((match ? match.score : 0) * 100),
    shared: (match && match.sharedTerms) || [],
    onlyA: (match && match.onlyHere) || [],
    onlyB: (match && match.onlyThere) || [],
  };
})();

const EmptyProject = () => {
  const [showSample, setShowSample] = useState(false);
  return (
    <Stack space="space.200">
      <SectionMessage appearance="information" title="Nothing to compare yet">
        <Text>
          This project has no issues yet, so there is nothing to compare. Triage Radar compares the text of
          the issues inside one project; it does not read anything outside it.
        </Text>
      </SectionMessage>
      <Text size="small">
        {`Create two issues that describe the same problem and press Rescan, or look at a fixed example below.`}
      </Text>
      <Button appearance="subtle" onClick={() => setShowSample((v) => !v)}>
        {showSample ? 'Hide the example' : 'Show a fixed example'}
      </Button>
      {showSample ? (
        <Box padding="space.200">
          <Text size="small">{`Example, not your data: two sample issues scored ${SAMPLE.score}%.`}</Text>
          <Inline space="space.100" alignBlock="center">
            <Strong>{SAMPLE.a.key}</Strong>
            <Text size="small">{SAMPLE.a.summary}</Text>
          </Inline>
          <Inline space="space.100" alignBlock="center">
            <Strong>{SAMPLE.b.key}</Strong>
            <Text size="small">{SAMPLE.b.summary}</Text>
          </Inline>
          <Text size="small">{`shared: ${SAMPLE.shared.join(', ')}`}</Text>
          <Text size="small">{`only in ${SAMPLE.a.key}: ${SAMPLE.onlyA.join(', ')} \u00b7 only in ${SAMPLE.b.key}: ${SAMPLE.onlyB.join(', ')}`}</Text>
          <Text size="small">Nothing here is linked and nothing is written to Jira.</Text>
        </Box>
      ) : null}
    </Stack>
  );
};

const ProjectRadar = ({ projectKey }) => {
  const [state, setState] = useState({ status: 'loading' });
  const [pending, setPending] = useState(null);
  const [linked, setLinked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [closePlan, setClosePlan] = useState(null);

  const askClose = useCallback(async (pair) => {
    setBusy(true);
    setNotice(null);
    try {
      const data = await invoke('proposeConsolidateInProject', { sourceKey: pair.source, targetKey: pair.target });
      if (data && data.status === 'needs_confirmation') {
        setClosePlan({ pair: `${pair.source}>${pair.target}`, data });
      } else {
        setNotice({ appearance: data && data.status === 'error' ? 'error' : 'warning', text: (data && (data.text || data.error)) || 'Nothing to close.' });
      }
    } catch (err) {
      setNotice({ appearance: 'error', text: String(err && err.message ? err.message : err) });
    } finally {
      setBusy(false);
    }
  }, []);

  const confirmClose = useCallback(async (pair) => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await invoke('consolidateInProject', { sourceKey: pair.source, targetKey: pair.target, confirmed: true });
      if (result && result.status === 'consolidated') {
        setLinked((keys) => [...keys, `${pair.source}>${pair.target}`]);
        setNotice({ appearance: 'success', text: result.text });
      } else {
        setNotice({ appearance: 'error', text: (result && (result.text || result.error)) || 'Nothing was closed.' });
      }
    } catch (err) {
      setNotice({ appearance: 'error', text: String(err && err.message ? err.message : err) });
    } finally {
      setClosePlan(null);
      setBusy(false);
    }
  }, []);

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const data = await invoke('getProjectClusters');
      setState({ status: 'ready', data });
    } catch (err) {
      setState({ status: 'error', message: String(err && err.message ? err.message : err) });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const confirm = useCallback(async (pair) => {
    setBusy(true);
    try {
      const result = await invoke('linkDuplicateInProject', {
        sourceKey: pair.source,
        targetKey: pair.target,
        confirmed: true,
      });
      if (result && (result.status === 'linked' || result.status === 'already_linked')) {
        setLinked((keys) => [...keys, `${pair.source}>${pair.target}`]);
        setNotice({ appearance: result.status === 'linked' ? 'success' : 'warning', text: result.text });
      } else {
        setNotice({ appearance: 'error', text: (result && (result.text || result.error)) || 'Nothing was linked.' });
      }
    } catch (err) {
      setNotice({ appearance: 'error', text: String(err && err.message ? err.message : err) });
    } finally {
      setPending(null);
      setBusy(false);
    }
  }, []);

  if (state.status === 'loading') {
    return (
      <Stack space="space.100">
        <Spinner size="medium" />
        <Text>Looking for groups of similar issues in this project...</Text>
      </Stack>
    );
  }

  if (state.status === 'error') {
    return (
      <SectionMessage appearance="error" title="Could not scan">
        <Text>{state.message}</Text>
      </SectionMessage>
    );
  }

  const { data } = state;
  if (data.error) {
    return (
      <SectionMessage appearance="warning" title="Nothing to scan">
        <Text>{data.error}</Text>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.200">
      {data.scanned === 0 ? <EmptyProject /> : null}
      <Text>
        {data.clusters.length
          ? `${data.clusters.length} ${data.clusters.length === 1 ? 'group' : 'groups'} of issues that look like each other, in ${data.projectKey}.`
          : data.scanned === 0
            ? `This project has no issues yet.`
            : `No two issues in ${data.projectKey} look like each other right now.`}
      </Text>
      <Text size="small">
        {data.capped
          ? `Scanned the first ${data.scanned} issues and stopped early (${data.stoppedBy === 'time' ? 'time budget' : 'safety cap'}); this project has more.`
          : `Scanned all ${data.scanned} issues in ${data.projectKey}, not a sample.`}
        {` Read in ${data.pages || 1} ${(data.pages || 1) === 1 ? 'request' : 'requests'} in ${Math.round(((data.scanMs || 0) + (data.matchMs || 0)) / 100) / 10}s${data.cached ? ' (from cache)' : ''}.`}
      </Text>
      <Text size="small">
        {`Matching is lexical: shared words, not meaning.`}
      </Text>
      <Text size="small">
        {`Issues land in the same group when each is the other's closest match and they score at least ${data.threshold}%, or when any two of them score at least ${data.strongThreshold || 65}%. Two tickets that read the same but name a different product, person or place are kept apart.`}
      </Text>
      {notice ? (
        <SectionMessage appearance={notice.appearance} title={notice.appearance === 'success' ? 'Linked' : 'Not linked'}>
          <Text>{notice.text}</Text>
        </SectionMessage>
      ) : null}
      {data.clusters.map((cluster) => (
        <ClusterCard
          key={cluster.members.map((m) => m.key).join('-')}
          cluster={cluster}
          pending={pending}
          linked={linked}
          busy={busy}
          onLink={(pair) => setPending(`${pair.source}>${pair.target}`)}
          onCancel={() => setPending(null)}
          onConfirm={confirm}
          threshold={data.threshold}
          closePlan={closePlan}
          onAskClose={askClose}
          onCancelClose={() => setClosePlan(null)}
          onConfirmClose={confirmClose}
        />
      ))}
      <Button appearance="subtle" onClick={load}>Rescan</Button>
    </Stack>
  );
};

// One resource serves both modules: the issue panel and the project page.
const Root = () => {
  const [extension, setExtension] = useState(null);

  useEffect(() => {
    view
      .getContext()
      .then((context) => setExtension((context && context.extension) || {}))
      .catch(() => setExtension({}));
  }, []);

  if (!extension) {
    return <Spinner size="medium" />;
  }
  // The issue wins over the project: the issue view carries both in its context.
  const target = pickView(extension);
  if (target.kind === 'project') {
    return <ProjectRadar projectKey={target.key} />;
  }
  return <App />;
};

ForgeReconciler.render(<Root />);

