# Raw Source Data Directory

Original campus source datasets are preserved **unmodified** in their original workspace directory:

- `maint ka map docs resources/map.osm` — OpenStreetMap XML extract covering MANIT Bhopal and surrounding Bhopal neighborhoods.
- `maint ka map docs resources/MANIT_Final_Dataset_v1.xlsx` — Consolidated MANIT Campus & Indoor Mapping Dataset v1.0 workbook.
- `maint ka map docs resources/MANIT_Final_Dataset_v1_CSV/` — CSV table exports of the consolidated v1.0 dataset (`Campus`, `Buildings`, `Departments`, `Floors`, `Rooms`, `Library_Spaces`, `Hostels`, `Hostel_Room_Ranges`, `Residential_Units`, `POIs_Facilities`, `Conflicts`, `Missing_Data`, `Floorplan_Sources`, `Survey_Priority`, `Sources`).
- `maint ka map docs resources/MANIT_Campus_Map_Master_Data_v0.1.xlsx` — Earlier v0.1 master data workbook (provenance incomplete; retained for auditability).
- `maint ka map docs resources/MANIT_Second_Pass_Report.docx` — Second-pass indoor mapping & gap assessment report.
- `maint ka map docs resources/gemini-code-1791225449255.html` — Earlier v0.2 merged HTML reference summary.

Do not modify files inside `maint ka map docs resources/`. Run `python scripts/process_osm.py` and `python scripts/import_campus_data.py` to regenerate normalized datasets in `data/processed/` and `public/geojson/`.
