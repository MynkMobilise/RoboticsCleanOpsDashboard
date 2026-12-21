// Past tasks loaded by the task completion report (GET /api/tenant/reports/tasks), kept by id so the task
// drawer can open them. The live model only holds today's tasks, and it is replaced on every full reload.
export const pastTasks = new Map();
