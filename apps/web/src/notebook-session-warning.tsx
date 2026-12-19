// Account and the signed-in invitation drawer are separate Manage categories.
// Only the active category renders this warning. Never include private content.
export const temporaryNotebookWarningId = "temporary-notebook-warning";

export function TemporaryNotebookWarning({ action }: { action: string }) {
  return (
    <div className="account-summary" id={temporaryNotebookWarningId}>
      <strong>{action} clears temporary notes in this tab.</strong>{" "}
      <span>In each campaign, open My notes → Files to download entries and unfinished drafts separately.</span>
    </div>
  );
}
