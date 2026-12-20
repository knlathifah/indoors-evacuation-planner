# Earthquake Evacuation Planner: an ArcGIS Indoors use case for Indonesia

**Live demo:** https://knlathifah.github.io/indoors-evacuation-planner/

A *building safety and security* scenario, modelled on [ArcGIS Indoors](https://www.esri.com/en-us/arcgis/products/arcgis-indoors/overview), set in a **fictional** four-storey office in Padang, West Sumatra (Graha Samudra Office).

![Evacuation drill with Tangga B closed](docs/screenshot.jpg)

## The problem

Padang sits on one of Indonesia's most active earthquake zones. Office buildings run evacuation drills, but the floor plans on the wall do not answer the questions building managers and the emergency response team (*tim tanggap darurat*) actually ask:

- If a stairwell is damaged, where does everyone go instead, and how much longer does it take?
- Which stairwell or exit becomes the bottleneck?
- Who cannot self-evacuate, and where will they be waiting?

## What the demo does

| Need | How the app handles it |
|---|---|
| See the evacuation plan | Floor-aware map of 4 levels showing occupant-weighted routes (thicker arrows mean more people), 3 stairwells, 4 exits, 3 assembly points (*titik kumpul*) and the safety equipment: APAR, hydrant boxes, first aid kits (P3K), manual call points and refuge areas. |
| Test a damage scenario | Pick a preset (Tangga B damaged; fire on the L2 east corridor with the lobby exit closed; Tangga A and B both lost), or click any stairwell, corridor segment or the lobby exit to close or reopen it. Routes recompute immediately. The lift is always excluded. |
| Rehearse the drill | **Start evacuation** simulates 612 occupants with pre-movement delay, individual walking speed, stair travel time and queues at stair doors and exits. The panels track the clock, people outside per assembly point, people still in rooms per floor, and room-by-room clearance. |
| Plan assisted evacuation | Occupants with limited mobility go to the refuge area of the nearest stairwell. The *Needs assistance* list shows where they are and how long they have been waiting, so the rescue team knows where to go. |

## Data model

The layers follow the ArcGIS Indoors information model, plus evacuation layers:

| File | Contents |
|---|---|
| `facilities`, `levels`, `units` | Indoors model: `FACILITY_ID`, `LEVEL_ID`, `VERTICAL_ORDER`, `UNIT_ID`, `USE_TYPE`, plus `OCCUPANCY` per room |
| `corridor_segments` | Blockable corridor pieces (`SEG_ID`, `LEVEL_ID`) |
| `safety_equipment` | APAR, hydrant, P3K, manual call point and refuge area per level |
| `exits`, `assembly_points` | Ground-floor exits and outdoor assembly points with capacity |
| `evacuation_routes` | Route segments for the normal scenario, with the number of people on each |
| `graph.json` | Indoor network: nodes and edges with travel time in seconds, and block IDs for stairs, corridors and the lobby exit |

`tools/gen_data.py` regenerates everything and computes the default routes with Dijkstra in Python. The browser recomputes routes from the assembly points whenever something is blocked.

## ArcGIS Online

The layers are published as hosted feature layers, together with a floor-aware web map (*Graha Samudra Office – Earthquake Evacuation (demo)*), in the author's ArcGIS Online organization.

## Stack

- ArcGIS Maps SDK for JavaScript 4.34, in plain HTML, CSS and JS with no build step
- Multi-source Dijkstra and a small event-driven queue simulation, both in the browser
- Occupants drawn on a canvas overlay, which keeps 600+ moving dots smooth
- Hosted on GitHub Pages

## Limitations and next steps

- This is a demo, not an engineering evacuation model. Flow rates, speeds and the pre-movement delay are typical values, not calibrated ones.
- Next steps: build the network as an Indoors routable network in ArcGIS Pro; drive scenarios from damage reports collected in Field Maps or Survey123; show live warden check-ins on an ArcGIS Dashboard.

---
*The building, the occupants and the numbers are invented. The Padang location is only for illustration.*
