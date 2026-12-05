import styles from "./screens.module.css";

export default function EditedNote({ was }: { was: string }) {
  return (
    <p className={styles.editedNote}>
      <span className={styles.statusPill}>edited</span>
      <span>{`was: ${was || "empty"}`}</span>
    </p>
  );
}
