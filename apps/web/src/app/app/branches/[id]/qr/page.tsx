"use client";

import { useEffect, useState } from "react";
import { Download, Printer, RefreshCw } from "lucide-react";
import { useBranch } from "@/components/BranchContext";
import { Button, FormError, Spinner } from "@/components/ui";
import { ApiError, api, apiBlobUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface QrInfo {
  orgName: string;
  branchName: string;
  address: string | null;
  shortCode: string;
  whatsappUrl: string | null;
  webJoinUrl: string;
  qrTarget: string;
  qrDataUrl: string;
}

/** Printable A4 poster. Uses print CSS: only the poster is printed. */
export default function QrPosterPage() {
  const { branch, reload } = useBranch();
  const { user } = useAuth();
  const [info, setInfo] = useState<QrInfo | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<QrInfo>(`/branches/${branch.id}/qr-info`).then(setInfo);
  }, [branch.id, branch.shortCode]);

  async function download(format: "png" | "svg") {
    const url = await apiBlobUrl(`/branches/${branch.id}/qr?format=${format}&size=2048`);
    const a = document.createElement("a");
    a.href = url;
    a.download = `qwik-${branch.shortCode}.${format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async function regenerate() {
    setBusy(true);
    setError(null);
    try {
      await api(`/branches/${branch.id}/regenerate-code`, { method: "POST" });
      await reload();
      setConfirming(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't create a new code.");
    } finally {
      setBusy(false);
    }
  }

  if (!info) return <Spinner />;

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      {/* Poster */}
      <article className="mx-auto w-full max-w-[520px] rounded-[var(--radius-card)] border border-line bg-surface px-10 py-12 text-center print:max-w-none print:border-0 print:px-0">
        <p className="text-lg font-bold text-muted">{info.orgName}</p>
        <h2 className="mt-1 font-board text-4xl font-black leading-tight">Skip the line</h2>
        <p className="mx-auto mt-3 max-w-[30ch] text-lg">
          {info.whatsappUrl
            ? "Scan to join the queue. We'll message you on WhatsApp when it's your turn."
            : "Scan to join the queue. Watch your place live and get a notification when it's your turn."}
        </p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={info.qrDataUrl} alt={`QR code that opens ${info.qrTarget}`} className="mx-auto mt-8 size-72" />
        <p className="mt-6 text-[15px] text-muted">No WhatsApp? Open this link:</p>
        <p className="font-bold break-all">{info.webJoinUrl.replace(/^https?:\/\//, "")}</p>
        <p className="mt-6 inline-flex items-center gap-2 rounded-lg bg-signal px-4 py-2 font-board text-xl font-extrabold">{info.shortCode}</p>
        <p className="mt-6 text-sm text-muted">
          {info.branchName}
          {info.address ? `, ${info.address}` : ""}
        </p>
      </article>

      <aside className="no-print flex w-full flex-col gap-5 lg:max-w-xs">
        <div className="flex flex-col gap-2">
          <Button variant="ink" onClick={() => window.print()}>
            <Printer className="size-4" aria-hidden />
            Print poster
          </Button>
          <Button variant="outline" onClick={() => void download("png")}>
            <Download className="size-4" aria-hidden />
            Download QR as PNG
          </Button>
          <Button variant="outline" onClick={() => void download("svg")}>
            <Download className="size-4" aria-hidden />
            Download QR as SVG
          </Button>
        </div>

        <div className="text-[15px]">
          <p className="font-bold">What the QR opens</p>
          <p className="mt-1 break-all text-muted">{info.qrTarget}</p>
          {!info.whatsappUrl && (
            <p className="mt-2 rounded-[var(--radius-ctl)] bg-signal-soft px-3 py-2 text-sm text-signal-ink">
              WhatsApp isn't connected yet, so the QR opens the web join page. After you connect a WhatsApp number, print the poster again.
            </p>
          )}
        </div>

        <p className="text-[15px] text-muted">Editing the business name, queues or hours never changes this QR code.</p>

        {user?.role === "OWNER" && (
          <div className="border-t border-line pt-5">
            <p className="font-bold">Replace the QR code</p>
            <p className="mt-1 text-[15px] text-muted">Only if a poster was misused. Every printed poster stops working.</p>
            <FormError message={error} />
            {confirming ? (
              <div className="mt-3 flex gap-2">
                <Button variant="stop" loading={busy} onClick={() => void regenerate()}>
                  Replace code
                </Button>
                <Button variant="ghost" onClick={() => setConfirming(false)}>
                  Keep current code
                </Button>
              </div>
            ) : (
              <Button className="mt-3" variant="stop" onClick={() => setConfirming(true)}>
                <RefreshCw className="size-4" aria-hidden />
                Replace QR code
              </Button>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
