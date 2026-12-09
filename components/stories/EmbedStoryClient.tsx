'use client';

import React, { useCallback } from 'react';
import MainLandmark from '@/components/cikartma/MainLandmark';
import ScrollyStoryPlayer from '@/components/stories/ScrollyStoryPlayer';
import { CLIENT_FETCH_TIMEOUTS, clientFetch } from '@/lib/clientFetch';
import type { StoryRecord } from '@/types/story';

interface EmbedStoryClientProps {
  story: StoryRecord;
}

export default function EmbedStoryClient({ story }: EmbedStoryClientProps) {
  const handleCompleteStory = useCallback(() => {
    void clientFetch(`/api/stories/${encodeURIComponent(story.id)}`, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      timeoutMs: CLIENT_FETCH_TIMEOUTS.telemetry,
    }).catch(() => {});
  }, [story.id]);

  return (
    <MainLandmark className="flex h-[100dvh] w-full items-center justify-center overflow-hidden bg-cik-bg p-1.5 sm:p-3">
      <div className="h-full w-full max-w-[460px]">
        <ScrollyStoryPlayer
          storyId={story.id}
          title={story.title}
          sourceUrl={story.sourceUrl}
          language={story.language}
          theme={story.theme}
          ctaConfig={story.ctaConfig}
          brandTheme={story.brandTheme}
          cards={story.cards}
          onCompleteStory={handleCompleteStory}
        />
      </div>
    </MainLandmark>
  );
}
