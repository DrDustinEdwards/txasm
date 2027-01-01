import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Stack } from "capsomer/react/stack";
import { Text } from "capsomer/react/text";

// The browser's own barcode reader (BarcodeDetector: Chrome on Android and macOS), else the same API from the `qr`
// package, which iPhone Safari and Windows need: plain JavaScript, so the page's policy needs no WebAssembly, and fetched
// only when scanning starts. It is typed here because TypeScript's DOM library does not carry it.
interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
type DetectorConstructor = new (options: { formats: ["qr_code"] }) => Detector;

async function makeDetector(): Promise<Detector> {
  const Native = (globalThis as { BarcodeDetector?: DetectorConstructor }).BarcodeDetector;
  const Reader = Native ?? (await import("qr/decode.js")).BarcodeDetector;
  return new Reader({ formats: ["qr_code"] });
}

const SAME_CODE_MS = 4000;
/** Whether a code just came into view: not seen in the last few seconds. Each sighting counts, so one held still is new once. */
export function newlySeen(seen: Map<string, number>, code: string, now: number): boolean {
  const last = seen.get(code);
  seen.set(code, now);
  return last === undefined || now - last >= SAME_CODE_MS;
}

const POLL_MS = 250;
const MAX_DETECT_FAILURES = 5;

/** What the desk is told when the camera does not start, by the browser's error name: a refusal, no camera, or another
 * fault, so a working camera with a different problem is not reported as a permission. */
export function cameraProblem(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "The camera could not be opened. Allow camera access, or search by name.";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "No camera was found. Search by name or type the code below.";
  return "The camera did not start. Search by name or type the code below.";
}

/**
 * A camera view that reads QR codes and hands each one to `onCode`. A code is new again only after a few seconds
 * out of view, so holding a ticket in view does not check a person in twice.
 */
export function CodeScanner({ onCode }: { onCode: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  // False on the server and on first render, then what the browser can do, so the page hydrates cleanly.
  const supported = useSyncExternalStore(
    () => () => {},
    () => Boolean(navigator.mediaDevices?.getUserMedia),
    () => false,
  );
  const [on, setOn] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const handler = useRef(onCode);
  useEffect(() => {
    handler.current = onCode;
  });

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let stopped = false;
    let failures = 0;
    const seen = new Map<string, number>();
    const reading = makeDetector();
    // Awaited once the camera plays; this only keeps it from going unheard when the camera itself is refused.
    reading.catch(() => {});
    void navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" } })
      .then(async (media) => {
        if (stopped || !video.current) {
          for (const track of media.getTracks()) track.stop();
          return;
        }
        stream = media;
        video.current.srcObject = media;
        await video.current.play();
        const detector = await reading;
        if (stopped) return;
        timer = setInterval(() => {
          const element = video.current;
          if (!element || element.readyState < 2) return;
          detector
            .detect(element)
            .then((found) => {
              failures = 0;
              const now = Date.now();
              for (const { rawValue } of found) {
                if (newlySeen(seen, rawValue, now)) handler.current(rawValue);
              }
            })
            .catch(() => {
              // One missed frame is nothing; several in a row means the detector is gone, so stop and say so.
              failures += 1;
              if (failures < MAX_DETECT_FAILURES) return;
              setProblem("Scanning stopped. Search by name or type the code below.");
              setOn(false);
            });
        }, POLL_MS);
      })
      .catch((error: unknown) => {
        setProblem(cameraProblem(error));
        setOn(false);
      });
    return () => {
      stopped = true;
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
      <div data-tour="scan">
        <button
          type="button"
          className="cap-btn"
          data-variant={on ? undefined : "primary"}
          onClick={() => {
            setProblem(null);
            setOn(!on);
          }}
        >
          {on ? "Stop Scanning" : "Scan with Camera"}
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
