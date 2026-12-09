"use client";

import { useState } from "react";
import { plainText, type Broadcast } from "@/lib/agent";
import styles from "@/app/page.module.css";

export default function ListenButton({ data }: { data: Broadcast | null }) {
  const [speaking, setSpeaking] = useState(false);

  const toggle = () => {
    if (!data || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const text = data.segments.map((s) => plainText(s.template, data.facts)).join(" ");
    const u = new SpeechSynthesisUtterance(text);
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(u);
  };

  return (
    <button className={styles.btn} onClick={toggle} disabled={!data}>
      {speaking ? "Stop" : "Listen"}
    </button>
  );
}
