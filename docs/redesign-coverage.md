# Redesign coverage (updated as work proceeds)

| Screen | Route | Roles | States | Status |
|---|---|---|---|---|
| Login | /login | all | error, loading | done (phase 1) |
| Forgot password | /forgot-password | all | - | todo |
| Shell: sidebar, top bar, shortcuts, How it works | all | all | - | done (phase 1) |
| Dashboard | /dashboard | all | empty/loading | todo (H1 added) |
| Masters: Parties / Transporters / Grades + modals, panels, delete confirms | /master?tab= | all (read-only for operator) | all | todo (tokens applied) |
| Operations: Inward / Dispatch / Billing tabs | /inventory?tab= | operator: no Billing | all | todo (tab from URL done) |
| Add inward | /inventory/add | admin, manager, operator | all | todo (H1 added) |
| Add dispatch | /dispatch/add | admin, manager, operator | all | todo (H1 added) |
| All inward entries | /inventory/list | all | all | todo |
| Dispatch sheet | /dispatch/list | all | all | todo |
| Bill sheet, add bill, edit bill, settle drawer | /billing/* | money roles | all | todo |
| Edit transaction / dispatch | /inventory/edit/:id, /dispatch/edit/:id | weights roles | all | todo |
| Reports | /reports/* | money roles | all | todo |
| Users | /settings/users | admin | all | todo |
| Settings | /settings/app | admin, manager | all | todo |
| My profile | /profile | all | - | todo |
| Weighbridge slip, gate pass print views | print | weights roles | - | todo |
| Search palette | Ctrl+K | all | - | kept, to verify |
| Notifications | - | - | - | removed (was mock data) |
| 403 / 404 / session expired / offline / error boundary | - | all | - | todo |
