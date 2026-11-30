import { useEffect, useState } from "react";
import api, { type ERStatus, type TraumaCard, isBackendOnline } from "./services/api";

const SAMPLE = "45 male, Silk Board bike skid, left leg fracture, BP 90/60 irukku, dizzy";

export default function App() {
  const [caseId] = useState("DEMO-FE");
  const [card, setCard] = useState<TraumaCard | null>(null);
  const [status, setStatus] = useState<ERStatus>("connecting");
  const [online, setOnline] = useState(false);
  const [hash, setHash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void isBackendOnline(true).then(setOnline);
    return api.connectERDesk(caseId, (updated) => setCard(updated), setStatus);
  }, [caseId]);

  const runExtraction = async () => {
    setBusy(true);
    try {
      const result = await api.extractClinicalData(caseId, SAMPLE);
      setCard(result.card);
      setOnline(result.source !== "client-offline-regex");
    } finally {
      setBusy(false);
    }
  };

  const generateSummary = async () => {
    const report = await api.getMLCReport(caseId);
    setHash(report.integrity_hash);
  };

  return (
    <main>
      <h1>ZeroHand · ER Desk</h1>
      <p>
        Backend: <strong>{online ? "online" : "offline fallback"}</strong> · Live feed:{" "}
        <strong>{status}</strong>
      </p>
      <section>
        <button onClick={() => void runExtraction()} disabled={busy}>
          {busy ? "Extracting…" : "Extract sample handover"}
        </button>
        <button onClick={() => card && void api.speakPrompt(card.copilot_prompt ?? "No prompt")}>
          Speak copilot prompt
        </button>
        <button onClick={() => void generateSummary()}>Generate MLC hash</button>
      </section>
      {card && (
        <section>
          <h2>Case {card.case_id}</h2>
          <ul>
            <li>Severity: {card.severity}</li>
            <li>Age / sex: {card.patient_age ?? "—"} / {card.patient_sex ?? "—"}</li>
            <li>BP: {card.vitals.bp_systolic ?? "—"}/{card.vitals.bp_diastolic ?? "—"}</li>
            <li>Prompt: {card.copilot_prompt ?? "—"}</li>
            <li>Diversion: {card.diversion_alert ?? "—"}</li>
          </ul>
        </section>
      )}
      {hash && <p>MLC SHA-256: <code>{hash}</code></p>}
    </main>
  );
}
