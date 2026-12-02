import { useParams } from "react-router-dom";
import { BusinessRecord } from "../components/business/BusinessRecord";

/** `/accounts/:accountId`: the business record (spec 111 §Ficha). A new id remounts the record. */
export default function AccountsPage(){
  const {accountId}=useParams();
  return accountId?<BusinessRecord key={accountId} accountId={accountId}/>:null;
}
