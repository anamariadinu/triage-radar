import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Text, Heading, Stack, Inline, Box, SectionMessage, Spinner, Link, Button, Strong,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const Row = ({ match, issueKey, pending, linked, busy, onAsk, onCancel, onConfirm }) => (
  <Box padding="space.100">
    <Inline space="space.100" alignBlock="center">
      <Link href={`/browse/${match.key}`} openNewTab>{match.key}</Link>
      <Text>{`${Math.round(match.score)}% match`}</Text>
      {match.status ? <Text size="small">{`\u00b7 ${match.status}`}</Text> : null}
      {match.ageDays !== null ? <Text size="small">open {match.ageDays}d</Text> : null}
    </Inline>
    <Text>{match.summary}</Text>
    {match.sharedTerms && match.sharedTerms.length ? (
      <Text size="small">shared: {match.sharedTerms.join(', ')}</Text>
    ) : null}

    {linked.includes(match.key) ? (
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
    ) : (
      <Button appearance="subtle" onClick={() => onAsk(match.key)} isDisabled={busy}>
        Link as duplicate
      </Button>
    )}
  </Box>
);

const App = () => {
  const [state, setState] = useState({ status: 'loading' });
  const [pending, setPending] = useState(null);
  const [linked, setLinked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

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
      if (result && result.status === 'linked') {
        setLinked((keys) => (keys.includes(targetKey) ? keys : [...keys, targetKey]));
        setNotice({ appearance: 'success', text: result.text });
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
        />
      ))}
      <Button appearance="subtle" onClick={load}>Rescan</Button>
    </Stack>
  );
};

ForgeReconciler.render(<App />);
