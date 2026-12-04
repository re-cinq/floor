import styles from "./screens.module.css";

export default function EditedNote({ was }: { was: string }) {
  return (
    <>
      <span className={styles.statusPill}>edited</span>
      <span>{`was: ${was || "empty"}`}</span>
    </>
  );
}
