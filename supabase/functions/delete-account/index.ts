import { deleteAccount } from './handler.ts';

Deno.serve((request) => deleteAccount(request, Deno.env));
