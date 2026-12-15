import { describe, expect, it } from '@jest/globals';

import { Card, IconButton, Text } from '@/components';

/*
 * Type-level checks. They are proven by `npm run typecheck` (tsc): if one of the marked lines ever
 * compiles, its @ts-expect-error becomes unused and tsc fails. The function is never called.
 */
function typeChecks(): void {
  const noop = () => undefined;

  // An icon-only button must have a label for screen readers.
  // @ts-expect-error label is required
  void (<IconButton icon="close" onPress={noop} />);
  void (<IconButton icon="close" label="Close" onPress={noop} />);

  // A pressable card must have a label too.
  // @ts-expect-error accessibilityLabel is required when onPress is set
  void (<Card onPress={noop}>{null}</Card>);
  void (
    <Card onPress={noop} accessibilityLabel="Open">
      {null}
    </Card>
  );

  // Only semantic icon names and colour tokens are accepted, never raw values.
  // @ts-expect-error not one of our icon names
  void (<IconButton icon="not-an-icon" label="X" onPress={noop} />);
  // @ts-expect-error raw hex values are not colour tokens
  void (<Text color="#FF0000">x</Text>);
}

describe('component prop types', () => {
  it('are enforced by the typecheck (see the @ts-expect-error lines)', () => {
    expect(typeof typeChecks).toBe('function');
  });
});
