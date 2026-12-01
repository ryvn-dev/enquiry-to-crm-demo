import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { DEFAULT_MODEL } from "../lib/providers/claude.ts";
import { currentMode, liveModel } from "../lib/providers/index.ts";
import { recordingsDir, recordingsSummary } from "../lib/providers/replay.ts";
import { longDateTime } from "../lib/display.ts";
import { Nav } from "./nav.tsx";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Enquiry to CRM",
  description: "Enquiry emails turned into CRM drafts by Claude, checked against the email, saved only after a person approves.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

function ModeBanner() {
  if (currentMode() === "live") {
    return (
      <div className="mode mode-live" role="status">
        <span className="mode-dot" aria-hidden />
        <strong>Live</strong>
        <span className="mode-detail">
          Each email is sent to the Claude API ({liveModel() ?? DEFAULT_MODEL}) the first time it is opened. Answers are cached on disk.
        </span>
      </div>
    );
  }
  const general = recordingsSummary(recordingsDir("general"));
  const freight = recordingsSummary(recordingsDir("freight"));
  const models = [...new Set([...general.models, ...freight.models])].sort();
  const day = (at: string | null) => (at ? longDateTime(at).replace(/, \d\d:\d\d UTC$/, "") : "an unknown date");
  return (
    <div className="mode mode-replay" role="status">
      <span className="mode-dot" aria-hidden />
      <strong>Replay with recorded model outputs</strong>
      <span className="mode-detail">
        {general.count + freight.count} outputs recorded from {models.join(", ") || "an unknown model"} ({general.count} enquiries
        on {day(general.lastAt)}, {freight.count} freight emails on {day(freight.lastAt)}). No API calls are made.
      </span>
    </div>
  );
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="topbar">
          <div className="topbar-inner">
            <a href="/" className="brand">
              <span className="brand-mark" aria-hidden>
                <svg viewBox="0 0 20 20" width="18" height="18">
                  <path d="M3 5.5h14v9H3z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                  <path d="M3.5 6l6.5 5 6.5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                </svg>
              </span>
              Enquiry to CRM
            </a>
            <Nav />
          </div>
        </header>
        <ModeBanner />
        <main className="page">{children}</main>
      </body>
    </html>
  );
}
