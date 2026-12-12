import { useState } from "react";

/** A save button that shows the reason a refused save gave, and clears it once a save goes through. */
export default function SaveButton({ label, onSave, disabled, primary }: { label: string; onSave: () => Promise<unknown>; disabled?: boolean; primary?: boolean }) {
  const [refusal, setRefusal] = useState("");

  const save = () => {
    void onSave().then(
      () => setRefusal(""),
      (error: Error) => setRefusal(error.message),
    );
  };

  return (
    <>
      <button type="button" onClick={save} disabled={disabled} data-primary={primary || undefined}>
        {label}
      </button>
      {refusal && <p role="alert">{refusal}</p>}
    </>
  );
}
