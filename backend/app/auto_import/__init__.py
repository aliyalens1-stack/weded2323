"""auto_import — Concierge car-import service.

Distinct from the open `marketplace` (delivery cluster) bidding flow.
This is a platform-managed service where the operator team curates car
candidates, runs TÜV-style inspection on the selected one, handles
purchase, customs, and door-to-door delivery to the target country.

Stages (single linear funnel, audited via auto_import_events):
    new → reviewing → sourcing → candidates_ready → inspecting
        → purchasing → customs → shipping → delivered
    (any → cancelled)
"""
