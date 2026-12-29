"""Generate fictional Juan Perez documents for AURA's manual integration checks.

Requires pypdf; XLSX uses only the Python standard library.
Run from any directory: python docs/fixtures/juan-perez/generate_fixtures.py
"""

from pathlib import Path
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject


HERE = Path(__file__).resolve().parent


def pdf_string(value: str) -> str:
    return value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def make_pdf(name: str, lines: list[str]) -> None:
    writer = PdfWriter()
    page = writer.add_blank_page(width=595, height=842)
    font = DictionaryObject({NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type1"), NameObject("/BaseFont"): NameObject("/Helvetica")})
    page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): DictionaryObject({NameObject("/F1"): writer._add_object(font)})})
    commands = [f"BT /F1 11 Tf 48 {785 - i * 24} Td ({pdf_string(line)}) Tj ET" for i, line in enumerate(lines)]
    stream = DecodedStreamObject()
    stream.set_data("\n".join(commands).encode("ascii"))
    page[NameObject("/Contents")] = writer._add_object(stream)
    with (HERE / name).open("wb") as output:
        writer.write(output)


def cell(reference: str, value: str) -> str:
    return f'<c r="{reference}" t="inlineStr"><is><t>{escape(value)}</t></is></c>'


def make_xlsx() -> None:
    rows = [
        ["Estudiante", "Juan Perez", "Periodo", "period-2026-1"],
        ["Materia", "Calculo I", "subjectId", "subject-calculo-1"],
        ["Tema", "Concepto", "Ejemplo", "Referencia"],
        ["Limites", "Un limite describe el valor al que se acerca una funcion.", "lim x->2 de (x+1) = 3", "Hoja Apuntes, fila 4"],
        ["Derivadas", "La derivada mide cambio instantaneo.", "d/dx (x^2) = 2x", "Hoja Apuntes, fila 5"],
        ["Integrales", "La integral definida acumula cambio en un intervalo.", "integral 0..1 de 2x dx = 1", "Hoja Apuntes, fila 6"],
    ]
    sheet_rows = []
    for number, values in enumerate(rows, start=1):
        sheet_rows.append(f'<row r="{number}">' + "".join(cell(f"{chr(65 + index)}{number}", value) for index, value in enumerate(values)) + "</row>")
    sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + "".join(sheet_rows) + "</sheetData></worksheet>"
    content_types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
    root_rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
    workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Apuntes" sheetId="1" r:id="rId1"/></sheets></workbook>'
    workbook_rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
    with ZipFile(HERE / "Juan_Perez_apuntes_calculo.xlsx", "w", ZIP_DEFLATED) as archive:
        for path, data in {
            "[Content_Types].xml": content_types,
            "_rels/.rels": root_rels,
            "xl/workbook.xml": workbook,
            "xl/_rels/workbook.xml.rels": workbook_rels,
            "xl/worksheets/sheet1.xml": sheet,
        }.items():
            archive.writestr(path, data)


make_pdf("Juan_Perez_horario_2026_1.pdf", [
    "AURA - HORARIO DE PRUEBA (NO OFICIAL)",
    "Estudiante: Juan Perez | Periodo: period-2026-1",
    "Lunes 08:00 - 10:00 Calculo I | Aula A-101",
    "Miercoles 08:00 - 10:00 Calculo I | Aula A-101",
    "Martes 10:00 - 12:00 Computacion en la Nube | Aula B-204",
    "Este horario es ficticio y debe confirmarse antes de usarlo.",
])
make_pdf("Juan_Perez_apuntes_calculo.pdf", [
    "AURA - APUNTES DE PRUEBA (NO OFICIALES)",
    "Autor ficticio: Juan Perez | Materia: Calculo I",
    "subjectId: subject-calculo-1 | periodId: period-2026-1",
    "Tema 1. Limites.",
    "Un limite describe el valor al que se acerca una funcion.",
    "Ejemplo: lim x->2 de (x+1) = 3.",
    "Tema 2. Derivadas.",
    "La derivada mide el cambio instantaneo de una funcion.",
    "Ejemplo: d/dx (x^2) = 2x.",
    "Tema 3. Integrales.",
    "La integral definida acumula cambio en un intervalo.",
    "Ejemplo: integral de 0 a 1 de 2x dx = 1.",
    "Solo el propietario debe poder consultar este material.",
])
make_xlsx()
(HERE / "Juan_Perez_formato_invalido.txt").write_text("Archivo de prueba no compatible con PDF ni XLSX.\n", encoding="utf-8")
