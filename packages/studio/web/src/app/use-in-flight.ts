import { useState } from "react";

export function useInFlight(): { isInFlight: boolean; track: (result: unknown) => void } {
  const [isInFlight, setIsInFlight] = useState(false);

  const track = (result: unknown) => {
    if (!(result instanceof Promise)) return;
    setIsInFlight(true);
    void result.finally(() => setIsInFlight(false));
  };

  return { isInFlight, track };
}
