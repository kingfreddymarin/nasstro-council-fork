import * as React from 'react';
import { Screen } from '@/components/app/screen';
import { FileViewerFeature } from '@/features/files/file-viewer';
import { useRouter } from '@/app/router';

export function FilesPage() {
  const { route } = useRouter();
  const path = route.params.get('path') || null;
  // _t is a nonce injected by OpenWith on every "Browse in Files" click so that
  // re-navigating to the same path still remounts FileViewerFeature and resets state.
  const nonce = route.params.get('_t') ?? '';
  const viewerKey = `${path ?? ''}:${nonce}`;

  return (
    <Screen fill>
      <div className="flex shrink-0 flex-col">
        <h1 className="text-xl font-semibold tracking-tight">Files</h1>
        <span className="text-muted-foreground text-xs">
          {path ? path : 'Browse and edit files from the Paramount floor'}
        </span>
      </div>
      <FileViewerFeature key={viewerKey} initialPath={path} />
    </Screen>
  );
}
