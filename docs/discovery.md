# Dellivery NDR pilot • discovery

## Who needs what

A courier records a failed cash-on-delivery attempt in the transport management system (TMS). The 40-person Gurugram desk calls from a spreadsheet and reaches about 35% of customers, sometimes after the return decision. Customers need a short way to correct the issue in their own language. Couriers need one reliable next instruction. Shift leads need an exception queue, intervention controls and a history. Brands pay ₹150–200 in freight per return. Finance wants an explanation above ₹10 per rescue.

The brief puts first-attempt failure at 18% of COD orders. The separate 31% return baseline needs its original cohort confirmed before an impact claim. The supplied 2,000 failures comprise 757 unreachable customers, 462 address issues, 270 requests for later delivery, 266 refusals and 245 COD issues. Language is missing on 613 reports. Start those in English with a language choice. A short confirmation preserves the previous preference.

## Five-day scope

| Day | Outcome |
| --- | --- |
| 1 | Map the failed-attempt feed, reason codes, safety constraints and baseline with the desk. |
| 2 | Poll all pages, deduplicate NDRs, limit calls per key, reconcile uncertain writes and prove a lost receipt cannot double-book. |
| 3 | Open a web chat for each eligible NDR. Confirm a specific date and window, full address including landmark and checked PIN, prepaid link request or explicit refusal. |
| 4 | Give operations a filtered inbox, human takeover, timelines and a single reminder. Offer browser voice after nonresponse. |
| 5 | Replay supplied conversations, test failure cases and demonstrate the limits of the sandbox. |

Chat is the primary channel per the kick-off. Aim for an opening within 30 minutes of the failed attempt. A queued message does not prove reach. At 30 minutes without a response, offer a browser call alongside the one reminder. Missed calls leave that message available. At 90 minutes, route silence to operations. These timings are pilot assumptions. Never return a shipment for silence. No real phone dialing, WhatsApp delivery, payment collection, route planning, commercial concessions or refunds are in scope.

## Four-week scorecard

| Metric | Cohort and target |
| --- | --- |
| RTO rate | Completed returns divided by pilot COD shipments on the same basis as the 31% baseline. Target below 24%. Obtain the full denominator and final status feed. |
| Re-attempt success | Delivered re-attempts divided by completed re-attempts, above 70%. Exclude pending attempts. |
| Resolution time | Median from failed attempt to verified outcome under two hours. Report open backlog and p90 separately. |
| Contact and rescue | Count distinct replies and confirmed deliveries separately. Rescue rate uses all pilot NDR shipments as denominator. A booking is an intermediate outcome. |
| Unit cost | Total channel, model, overhead and desk cost divided by verified rescued shipments. Show unavailable without sufficient data. |

## Highest risks and decisions

A lost write response can penalise a courier. Retain one operation key and read the shipment back. A rejected time can sound like a parcel refusal. Ask for one unambiguous choice and expire old proposals. Suppress STOP before responding or calling a model, even during takeover. Keep identifiers, addresses and transcripts out of prompts and logs. Require a verified shipment session for any private action.

Before expanding, agree the cohort, final delivery signal, identity channel, retention, reminder timing and free-only provider limits with the owners. Compare a phased pilot against similar brands and regions over the same period. Stop automation for any duplicate booking, post-STOP outreach or wrong-shipment write.
