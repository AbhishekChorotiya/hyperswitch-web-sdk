// Path routing without a router: `/return` is the redirect return page, everything else is the checkout.
import { CheckoutPage } from "./checkout-page.js";
import { ReturnPage } from "./return-page.js";

export function App() {
  return location.pathname === "/return" ? <ReturnPage /> : <CheckoutPage />;
}
