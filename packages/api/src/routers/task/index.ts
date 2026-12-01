import { byId } from "./by-id";
import { create } from "./create";
import { deleteTask } from "./delete";
import { list } from "./list";
import { toggle } from "./toggle";
import { update } from "./update";

export const taskRouter = {
  list,
  byId,
  create,
  update,
  toggle,
  // `delete` is a reserved word — aliased from deleteTask
  delete: deleteTask,
};
