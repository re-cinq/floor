/** The listeners one kind of frame is handed to, each removable by the function its subscription returned. */
export class ListenerSet<Frame = void> {
  private readonly listeners = new Set<(frame: Frame) => void>();

  subscribe(listener: (frame: Frame) => void): () => void {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  emit(frame: Frame): void {
    this.listeners.forEach((listener) => listener(frame));
  }
}
