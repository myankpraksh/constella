# Production checkpoints

Before narration: every factual claim maps to a durable evidence ID; names, dates, quotes, and permissions are verified.

Before render: no blocking asset request is open; all asset IDs and the narration ID exist in run state.

Before approval: render status is complete; the operator can inspect the exact output; approval notes identify what was reviewed.

Before publish: `approve_run` succeeded in the current plugin process for the same run. Call only `publish_run`; its internal, one-run approval capability is intentionally unavailable to the model.

