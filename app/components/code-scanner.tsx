import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";

// The browser's own barcode reader (BarcodeDetector, Chromium on Android and desktop). It is typed here because
// TypeScript's DOM library does not carry it. A browser without it gets no scan button: the page's search finds a person
// by name or typed code instead.
interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
type DetectorConstructor = new (options: { formats: string[] }) => Detector;

const SAME_CODE_MS = 4000;
const POLL_MS = 250;

function detectorConstructor(): DetectorConstructor | null {
  return (globalThis as { BarcodeDetector?: DetectorConstructor }).BarcodeDetector ?? null;
}

/**
 * A camera view that reads QR codes and hands each one to `onCode`. The same code read again within a few seconds is
 * ignored, so holding a ticket in view does not check a person in twice.
 */
export function CodeScanner({ onCode }: { onCode: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  // False on the server and on first render, then what the browser can do, so the page hydrates cleanly.
  const supported = useSyncExternalStore(
    () => () => {},
    () => Boolean(detectorConstructor() && navigator.mediaDevices?.getUserMedia),
    () => false,
  );
  const [on, setOn] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const handler = useRef(onCode);
  useEffect(() => {
    handler.current = onCode;
  });

  useEffect(() => {
    const Detector = detectorConstructor();
    if (!on || !Detector) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;
    const detector = new Detector({ formats: ["qr_code"] });
    const seen = new Map<string, number>();
    void navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" } })
      .then(async (media) => {
        if (cancelled || !video.current) {
          for (const track of media.getTracks()) track.stop();
          return;
        }
        stream = media;
        video.current.srcObject = media;
        await video.current.play();
        timer = setInterval(() => {
          const element = video.current;
          if (!element || element.readyState < 2) return;
          void detector.detect(element).then((found) => {
            const now = Date.now();
            for (const { rawValue } of found) {
              if (now - (seen.get(rawValue) ?? 0) < SAME_CODE_MS) continue;
              seen.set(rawValue, now);
              handler.current(rawValue);
            }
          });
        }, POLL_MS);
      })
      .catch(() => {
        setProblem("The camera could not be opened. Allow camera access, or search by name.");
        setOn(false);
      });
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      if (stream) for (const track of stream.getTracks()) track.stop();
    };
  }, [on]);

  if (!supported) {
    return (
      <Text size="small" tone="muted">
        This browser cannot scan from the camera. Search by name or type the code below.
      </Text>
    );
  }
  return (
    <Stack gap={3}>
      {on ? (
        // A camera preview has no text to describe; the result of each scan is announced by the page.
        <video ref={video} muted playsInline className="scan-view" aria-label="Camera view" />
      ) : null}
      <div>
        <button
          type="button"
          className="cap-btn"
          data-variant={on ? undefined : "primary"}
          onClick={() => {
            setProblem(null);
            setOn(!on);
          }}
        >
          {on ? "Stop scanning" : "Scan with camera"}
        </button>
      </div>
      {problem ? (
        <Text size="small" role="alert">
          {problem}
        </Text>
      ) : null}
    </Stack>
  );
}
