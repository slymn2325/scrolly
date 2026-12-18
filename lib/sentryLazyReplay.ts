import { addIntegration } from '@sentry/nextjs';

export async function registerLazyReplayIntegration(): Promise<void> {
  const { replayIntegration } = await import('@sentry/replay');
  addIntegration(
    replayIntegration({
      maskAllText: true,
      blockAllMedia: true,
    })
  );
}
