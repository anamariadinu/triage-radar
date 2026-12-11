import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Text, Heading, Stack, Inline, Box, Badge, Lozenge, SectionMessage, Spinner, Link, Button,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const Row = ({ match }) => (
  <Box padding="space.100">
    <Inline space="space.100" alignBlock="center">
      <Link href={`/browse/${match.key}`} openNewTab>{match.key}</Link>
      <Badge text={`${match.score}%`} />
      {match.status ? <Lozenge text={match.status} /> : null}
      {match.ageDays !== null ? <Text size="small">open {match.ageDays}d</Text> : null}
    </Inline>
    <Text>{match.summary}</Text>
    {match.sharedTerms && match.sharedTerms.length ? (
      <Text size="small">shared: {match.sharedTerms.join(', ')}</Text>
    ) : null}
  </Box>
);

const App = () => {
  const [state, setState] = useState({ status: 'loading' });

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const data = await invoke('getSimilar');
      setState({ status: 'ready', data });
    } catch (err) {
      setState({ status: 'error', message: String(err && err.message ? err.message : err) });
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
      {data.matches.map((match) => (
        <Row key={match.key} match={match} />
      ))}
      <Button appearance="subtle" onClick={load}>Rescan</Button>
    </Stack>
  );
};

ForgeReconciler.render(<App />);
