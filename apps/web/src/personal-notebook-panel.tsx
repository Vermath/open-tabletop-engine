import { NotebookEditor, type LiveNotebook } from "./personal-notebook-editor.js";
import { NotebookFiles } from "./personal-notebook-files.js";
import { notebookKey } from "./personal-notebook.js";

type Props = Omit<LiveNotebook, "Files"> & { close(): void };

/** Supply the settings, import and device controls only for a live seat.
 * The offline page imports the editor directly, including its local downloader. */
export default function PersonalNotebook({ close, ...context }: Props) {
  const key = notebookKey(context.seat);
  return <NotebookEditor key={key} storageKey={key} online={{ ...context, Files: NotebookFiles }} close={close} />;
}
