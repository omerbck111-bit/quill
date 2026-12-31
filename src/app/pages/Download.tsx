import { Download as DownloadIcon, GitBranch } from 'lucide-react'

export function Download() {
  return (
    <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[640px] px-5 py-8 md:px-6 md:py-10">
        <h1 className="text-[24px] font-semibold tracking-[-0.02em]">Download</h1>
        <p className="mt-2 text-[14px] text-muted">
          Get the app and run it yourself. The remote AI key stays on your server; local AI works offline.
        </p>

        <div className="mt-6 rounded-card bg-surface p-5 shadow-card">
          <h2 className="text-[15px] font-medium">Android app (APK)</h2>
          <p className="mt-1 text-[13px] text-muted">Install on your phone. The app opens the live Quill AI and signs in with Freebuff.</p>
          <a
            href="/downloads/quill-app.apk"
            download
            className="mt-4 inline-flex h-10 items-center gap-2 rounded-control bg-fg px-4 text-[14px] font-medium text-white transition-colors hover:bg-[#2e2c27]"
          >
            <DownloadIcon className="size-4" />
            Download APK
          </a>
          <p className="mt-2 text-[12px] text-faint">File: /downloads/quill-app.apk (Android 7.0 and newer, version 1.1.0)</p>
          <p className="mt-1 text-[12px] text-faint">Open the downloaded quill-app.apk on the phone. If the phone blocks it, allow "Install unknown apps" for your browser and tap Install.</p>
        </div>

        <div className="mt-6 rounded-card bg-surface p-5 shadow-card">
          <h2 className="text-[15px] font-medium">Web app (this build)</h2>
          <p className="mt-1 text-[13px] text-muted">Download the built static bundle and serve it, or open index.html.</p>
          <a
            href="/downloads/quill-app.zip"
            download
            className="mt-4 inline-flex h-10 items-center gap-2 rounded-control bg-fg px-4 text-[14px] font-medium text-white transition-colors hover:bg-[#2e2c27]"
          >
            <DownloadIcon className="size-4" />
            Download app (zip)
          </a>
          <p className="mt-2 text-[12px] text-faint">File: /downloads/quill-app.zip</p>

          <a
            href="https://github.com/omerbck111-bit/quill/archive/refs/heads/main.zip"
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex h-9 items-center gap-2 rounded-tile px-3 text-[13px] font-medium text-fg transition-colors hover:bg-surface-2"
          >
            <GitBranch className="size-4" />
            One-click download from GitHub (latest source)
          </a>
        </div>

        <div className="mt-6 rounded-card bg-surface p-5 shadow-card">
          <h2 className="text-[15px] font-medium">Run locally</h2>
          <pre className="mt-3 overflow-x-auto rounded-tile bg-surface-2 p-3 text-[12.5px] font-mono text-fg">
{`bun install
cp .env.example .env   # add your OPENAI_API_KEY
bun run dev            # http://localhost:5173`}
          </pre>
        </div>

        <div className="mt-6 rounded-card bg-surface p-5 shadow-card">
          <h2 className="text-[15px] font-medium">Source</h2>
          <p className="mt-1 text-[13px] text-muted">Everything is saved in the project. See DEVLOG.md for the full change history.</p>
          <a
            href="https://github.com/omerbck111-bit/quill"
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex h-9 items-center gap-2 rounded-tile px-3 text-[13px] font-medium text-fg transition-colors hover:bg-surface-2"
          >
            <GitBranch className="size-4" />
            Source repository
          </a>
        </div>
      </div>
    </div>
  )
}
