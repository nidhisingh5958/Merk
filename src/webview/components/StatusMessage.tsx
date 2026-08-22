interface StatusMessageProps {
  message: string;
}

/** Shared visual for the loading/empty/error states — see App.tsx and
 * GraphView.tsx for where each is triggered. */
export function StatusMessage({ message }: StatusMessageProps): JSX.Element {
  return (
    <div className="status-message">
      <p>{message}</p>
    </div>
  );
}
