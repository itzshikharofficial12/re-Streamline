import Link from 'next/link';
import type { Legal } from '../legal';
import type { DocSection } from '../types';

export const goingLiveIntro = () => (
  <p>
    You can go live from your browser with your camera and microphone, no software needed, or use
    streaming software such as OBS for scenes, overlays and screen capture. Everything happens in{' '}
    <b>Creator Studio</b>.
  </p>
);

export const goingLiveSections = (_l: Legal): DocSection[] => [
  {
    id: 'create',
    title: '1. Create a stream',
    body: (
      <>
        <p>
          In Creator Studio choose <b>Go live</b> or <b>Streams → New stream</b> and fill in the
          details:
        </p>
        <ul>
          <li>
            <b>Title, description, tags and category</b> help people find you.
          </li>
          <li>
            <b>Thumbnail:</b> upload your own, or StreamLine uses a live preview.
          </li>
          <li>
            <b>Visibility:</b> Public (listed), Unlisted (only people with the link) or Private
            (only you).
          </li>
          <li>
            <b>Language</b>, <b>18+ audience</b> and <b>Includes paid promotion</b>: set these
            honestly; viewers see them.
          </li>
          <li>
            <b>Schedule</b> a start time to show an upcoming countdown on your channel.
          </li>
          <li>
            <b>Save a replay</b>: when on, the broadcast is recorded in every quality.
          </li>
        </ul>
      </>
    )
  },
  {
    id: 'browser',
    title: '2a. Go live from your browser',
    body: (
      <ol>
        <li>
          Open the stream manager and keep the source switch on <b>Webcam</b>.
        </li>
        <li>Allow camera and microphone access when your browser asks.</li>
        <li>
          Check the preview, then press <b>Go live</b>. Keep the tab open while you stream.
        </li>
      </ol>
    )
  },
  {
    id: 'software',
    title: '2b. Use streaming software (OBS)',
    body: (
      <>
        <ol>
          <li>
            In the stream manager switch the source to <b>Streaming software</b>. The{' '}
            <b>Encoder setup</b> card shows the server URL and your stream key.
          </li>
          <li>
            In OBS: <b>Settings → Stream</b>, service <i>Custom</i>, paste the server and the key.
          </li>
          <li>Start streaming in OBS. StreamLine detects it and goes live.</li>
        </ol>
        <p>
          Your stream key is like a password: never share it or show it on stream. If it leaks,
          press <b>Rotate</b> to make a new one.
        </p>
      </>
    )
  },
  {
    id: 'health',
    title: '3. While you are live',
    body: (
      <ul>
        <li>
          <b>Stream health</b> shows viewers, peak, bitrate, frame rate, resolution and packet loss.
          Aim for a stable bitrate and no dropped frames.
        </li>
        <li>
          Viewers get several qualities (for example 720p, 480p, 360p) so people on slow connections
          can still watch.
        </li>
        <li>
          If your connection drops, StreamLine waits a short grace period for you to reconnect
          before ending the stream; viewers see &ldquo;The creator is reconnecting…&rdquo;.
        </li>
        <li>The live chat sits beside the stream manager so you can moderate as you go.</li>
      </ul>
    )
  },
  {
    id: 'after',
    title: '4. After the stream',
    body: (
      <ul>
        <li>
          <b>Recordings</b> lists your replays: make them public or hidden, copy links, edit details
          or delete them.
        </li>
        <li>
          <b>Analytics</b> shows viewers over time, peak, watch time and chat activity for each
          stream.
        </li>
      </ul>
    )
  },
  {
    id: 'rules',
    title: 'Stay within the rules',
    body: (
      <p>
        Only stream content you have the rights to, follow the{' '}
        <Link href="/docs/guidelines">Community Guidelines</Link>, and mark mature content. Staff
        can end streams that break the rules; you&apos;ll be told why.
      </p>
    )
  }
];
