import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Panel, EmptyState } from "@/components/ui/feedback";

export default function NotFound() {
  return (
    <Panel>
      <EmptyState
        title="This page isn't in the ledger"
        action={
          <Button asChild>
            <Link to="/">Go to the dashboard</Link>
          </Button>
        }
      >
        The link may be old, or the loan may have been deleted.
      </EmptyState>
    </Panel>
  );
}
