# Trial and plan events (PostHog)

What Stripe did with a trial or a plan, sent from the Stripe webhook (`web/src/app/api/stripe/webhook/route.ts`, rules in `web/src/lib/billing/trial-events.ts`). Count trials with these, not with `onboarding_plan_selected`: that one is sent on the plan step's click, before Stripe Checkout and the card, so it counts people who never started a trial.

## The four events

| Event             | Fires (Stripe webhook event)                                                                                                                                                                                                                         | Properties                                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `trial_started`   | `checkout.session.completed` whose subscription is `trialing`.                                                                                                                                                                                       | `trial_end` (ISO), `has_first_month_offer` (the trial's first paid month offer) |
| `plan_purchased`  | `checkout.session.completed` whose subscription is `active` (buy now, annual); or `customer.subscription.updated` from `incomplete` to `active` (a delayed payment, such as SEPA, that went through).                                                | `has_discount`, `source` (`checkout` or `delayed_payment`)                      |
| `trial_converted` | `customer.subscription.updated` from `trialing` to `active`: the first paid invoice.                                                                                                                                                                 | `has_discount` (a discount on the subscription, the first-month offer included) |
| `trial_canceled`  | `customer.subscription.updated` that sets `cancel_at_period_end` while `trialing` (`when: scheduled`); or `customer.subscription.deleted` of a subscription that ended on or before its trial end without having been set to cancel (`when: ended`). | `trial_end` (ISO), `when`                                                       |

Every event also carries `organization_id`, `plan_id` and `interval` (`month` or `year`). No e-mail, name or Stripe id.

A trial set to cancel and then ended by Stripe at its trial end is counted once, when it was set. A trial whose first charge fails goes to `past_due`: no event is sent then, and none if it is paid later.

## Identity

The person is the user who started the Checkout (the subscription's `checkout_user_id` metadata, set by `/api/stripe/checkout`): the id the browser identifies with, so these events join the browser's events and funnels (for example `onboarding_plan_selected` → `trial_started` → `trial_converted`). Subscriptions made before that metadata existed are sent as the organization's first admin, as the core-loop funnel's workspace events are (`core-loop-funnel.md`).

## Sent once

Stripe sends a webhook event again until it is answered. Each PostHog event's `uuid` is made from the Stripe event's id, and its `timestamp` is the Stripe event's, so a delivery sent again is the same event and PostHog keeps one. A PostHog failure is logged (`[billing-events]`) and never fails the webhook.

Nothing is sent without the web's `NEXT_PUBLIC_POSTHOG_KEY` (and `NEXT_PUBLIC_POSTHOG_HOST` must be an absolute URL on the server), so self-hosted installs send nothing.
