"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Button } from "@takemore/ui";

type InstallPrompt = Event & { prompt: () => Promise<unknown> };

const InstallContext = createContext({
  installed: false,
  prompt: null as InstallPrompt | null,
  clearPrompt: () => {},
});

export function OpsInstallProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)");
    const navigatorWithStandalone = navigator as Navigator & { standalone?: boolean };
    const updateDisplayMode = () => setInstalled(standalone.matches || navigatorWithStandalone.standalone === true);
    const savePrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const finishInstall = () => {
      setInstalled(true);
      setPrompt(null);
    };

    updateDisplayMode();
    standalone.addEventListener("change", updateDisplayMode);
    window.addEventListener("beforeinstallprompt", savePrompt);
    window.addEventListener("appinstalled", finishInstall);
    return () => {
      standalone.removeEventListener("change", updateDisplayMode);
      window.removeEventListener("beforeinstallprompt", savePrompt);
      window.removeEventListener("appinstalled", finishInstall);
    };
  }, []);

  return (
    <InstallContext.Provider value={{ installed, prompt, clearPrompt: () => setPrompt(null) }}>
      {children}
    </InstallContext.Provider>
  );
}

export function OpsInstallLink({ className }: { className?: string }) {
  const { installed } = useContext(InstallContext);
  if (installed) return null;

  return (
    <Link href="/install" className={`inline-flex min-h-11 items-center text-sm text-accent hover:underline ${className ?? ""}`}>
      Install OPS
    </Link>
  );
}

export function OpsInstallGuide({ children }: { children: ReactNode }) {
  const { installed, prompt, clearPrompt } = useContext(InstallContext);

  async function install() {
    if (!prompt) return;
    clearPrompt();
    try {
      await prompt.prompt();
    } catch {
      // The manual steps stay available if the browser withdraws its offer.
    }
  }

  if (installed) return <p className="text-sm text-muted" role="status">OPS is installed.</p>;

  return (
    <>
      {prompt && <Button className="min-h-11 w-full sm:w-auto" type="button" onClick={install}>Install app</Button>}
      {children}
    </>
  );
}
