import { createContext, useContext } from "react";

/** Opens a task in the detail panel; provided by TaskContainer. */
export const OpenTaskContext = createContext<(taskId: string) => void>(() => {});
export const useOpenTask = () => useContext(OpenTaskContext);
