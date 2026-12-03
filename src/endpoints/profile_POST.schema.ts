import { z } from "zod";
import {postJson} from "../helpers/apiClient";
import {userSexInput,type UserSex} from "../helpers/userSex";
export const schema=z.object({
  displayName:z.string().trim().min(1).max(120),
  fullName:z.string().trim().max(180).nullable(),
  phone:z.string().trim().max(80).nullable(),
  /** Legacy stored values (F/M) are normalized instead of failing the save. */sex:userSexInput
});
export type InputType=Omit<z.input<typeof schema>,"sex">&{sex:UserSex|null};
export type OutputType={ok:true;user:{id:number;email:string;displayName:string;fullName:string|null;avatarUrl:string|null;role:"admin"|"user"}};
export const postProfile=async(body:InputType):Promise<OutputType>=>{
  return postJson<OutputType>("/_api/profile",schema.parse(body));
};