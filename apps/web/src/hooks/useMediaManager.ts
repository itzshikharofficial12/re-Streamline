'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { MediaManager, type MediaManagerState, type PreviewSource } from '../lib/mediaManager';

export function useMediaManager(autoStart = false) {
  const managerRef = useRef<MediaManager | null>(null);

  // Maintain a stable MediaManager instance per hook lifecycle
  if (!managerRef.current) {
    managerRef.current = new MediaManager();
  }

  const manager = managerRef.current;

  const [mediaState, setMediaState] = useState<MediaManagerState>(() => manager.getState());
  const [activeStream, setActiveStream] = useState<MediaStream | null>(() =>
    manager.getActiveStream()
  );
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(() =>
    manager.getPreviewStream()
  );

  // Stable single lifecycle effect: subscribes on mount, disposes on unmount, handles StrictMode re-mount
  useEffect(() => {
    if (manager.isDisposed) {
      manager.reactivate();
    }

    const unsub = manager.subscribe((state, stream) => {
      setMediaState(state);
      setActiveStream(stream);
      setPreviewStream(manager.getPreviewStream());
    });

    if (autoStart) {
      manager.initializeMedia().catch(() => {});
    } else {
      manager.enumerateDevices().catch(() => {});
    }

    return () => {
      unsub();
      manager.dispose();
    };
  }, [manager, autoStart]);

  const startMedia = useCallback(async () => {
    await manager.initializeMedia();
  }, [manager]);

  const toggleCamera = useCallback(async () => {
    await manager.toggleCamera();
  }, [manager]);

  const toggleMicMute = useCallback(() => {
    return manager.toggleMicMute();
  }, [manager]);

  const toggleMicrophone = useCallback(async () => {
    await manager.toggleMicrophone();
  }, [manager]);

  const startMicrophone = useCallback(
    async (deviceId?: string) => {
      await manager.startMicrophone(deviceId);
    },
    [manager]
  );

  const stopMicrophone = useCallback(() => {
    manager.stopMicrophone();
  }, [manager]);

  const releaseMicrophone = useCallback(() => {
    manager.releaseMicrophone();
  }, [manager]);

  const startScreenShare = useCallback(async () => {
    await manager.startScreenShare();
  }, [manager]);

  const stopScreenShare = useCallback(() => {
    manager.stopScreenShare();
  }, [manager]);

  const selectCamera = useCallback(
    async (deviceId: string) => {
      await manager.selectCamera(deviceId);
    },
    [manager]
  );

  const selectMicrophone = useCallback(
    async (deviceId: string) => {
      await manager.selectMicrophone(deviceId);
    },
    [manager]
  );

  const switchPreviewSource = useCallback(
    (source: PreviewSource) => {
      manager.switchPreviewSource(source);
    },
    [manager]
  );

  const clearError = useCallback(() => {
    manager.clearError();
  }, [manager]);

  return {
    ...mediaState,
    activeStream,
    previewStream,
    startMedia,
    toggleCamera,
    toggleMicMute,
    toggleMicrophone,
    startMicrophone,
    stopMicrophone,
    releaseMicrophone,
    startScreenShare,
    stopScreenShare,
    selectCamera,
    selectMicrophone,
    switchPreviewSource,
    clearError
  };
}
