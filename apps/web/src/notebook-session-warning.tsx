// Account and the invitation form can appear together. Each action must
// describe its own warning. Never include the private content.
export const temporaryNotebookWarningId = "temporary-notebook-warning";

export function TemporaryNotebookWarning({ action, id = temporaryNotebookWarningId }: { action: string; id?: string }) {
  return (
    <div className="account-summary" id={id}>
      <strong>{action} clears temporary notes in this tab.</strong>{" "}
      <span>In each campaign, open My notes → Files to download entries and unfinished drafts separately.</span>
    </div>
  );
}
