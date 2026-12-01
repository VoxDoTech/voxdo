import { byId } from "./by-id";
import { deleteUser } from "./delete";
import { list } from "./list";
import { search } from "./search";

export const adminUsersRouter = {
  list,
  byId,
  search,
  delete: deleteUser,
};
