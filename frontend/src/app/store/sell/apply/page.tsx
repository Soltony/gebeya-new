import { redirect } from 'next/navigation';

/** The application form is the registration card on /store/sell now; older links land there. */
export default function StoreSellApplyPage() {
  redirect('/store/sell#apply');
}
