"use client";

import { useEffect, useRef } from "react";

export default function PrintDocumentButton({ auto = false }: { auto?: boolean }) {
  const opened = useRef(false);
  useEffect(() => {
    if (!auto) return;
    let active = true;
    const prepare = async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map(image => image.decode().catch(() => undefined)));
      if (!active || opened.current) return;
      opened.current = true;
      window.print();
    };
    void prepare();
    return () => { active = false; };
  }, [auto]);

  return <button type="button" onClick={() => window.print()}
    className="print:hidden rounded-lg border border-black/30 px-3 py-1.5 text-sm font-medium hover:bg-black hover:text-white">
    Print
  </button>;
}
