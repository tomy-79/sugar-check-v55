from pathlib import Path
import openpyxl
import pandas as pd

EXPECTED_TABS = [
    "Login_dan_Profil",
    "Catatan_Gula",
    "Tracker_Aktivitas_dan_Kalori",
]

def load_all_tabs(xlsx_path: str = "SugarCheck_Terkoneksi_Fitur.xlsx") -> dict[str, pd.DataFrame]:
    path = Path(xlsx_path)
    xls = pd.ExcelFile(path)
    return {name: pd.read_excel(xls, sheet_name=name) for name in xls.sheet_names}

def append_tab_row(xlsx_path: str, tab_name: str, values: list) -> None:
    if tab_name not in EXPECTED_TABS:
        raise ValueError(f"Tab tidak dikenal: {tab_name}")
    wb = openpyxl.load_workbook(xlsx_path)
    ws = wb[tab_name]
    ws.append(values)
    wb.save(xlsx_path)

if __name__ == "__main__":
    print("Sinkronisasi Excel Sugar Check! siap.")
