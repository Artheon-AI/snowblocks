"""Rebuild the examples with Python, Pillow, ReportLab, XlsxWriter and the Lato fonts."""
from datetime import datetime
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from xlsxwriter import Workbook

folder = Path(__file__).parent
fonts = Path("/usr/share/fonts/truetype/lato")
regular = str(fonts / "Lato-Regular.ttf")
bold = str(fonts / "Lato-Bold.ttf")
ink, teal, mist = "#183343", "#16796E", "#E1F2ED"

# The same table for a spreadsheet and for someone who imports shifts.
with Workbook(folder / "Roster warehouse 2, November.xlsx") as book:
    book.set_properties({"created": datetime(2026, 11, 1)})
    sheet = book.add_worksheet("Warehouse 2")
    sheet.set_column("A:F", 14)
    heading = book.add_format({"bold": True, "bg_color": teal, "font_color": "white"})
    for index, row in enumerate((folder / "November shifts.csv").read_text().splitlines()):
        sheet.write_row(index, 0, row.split(","), None if index else heading)

# A floor plan, drawn from the loading doors up to the office.
plan = Image.new("RGB", (1080, 670), "white")
draw = ImageDraw.Draw(plan)
draw.text((55, 35), "Warehouse 2   /   Pilot area", ink, ImageFont.truetype(bold, 38))
for left, top, right, bottom, label, colour in [
    (55, 120, 330, 235, "Office", mist), (350, 120, 1025, 235, "Packing", mist),
    (55, 490, 530, 615, "Receiving", "#FAEACD"), (550, 490, 1025, 615, "Dispatch", "#FAEACD"),
    *((55 + 165*i, 270, 200 + 165*i, 455, f"Row {i+1}", mist) for i in range(6)),
]:
    draw.rounded_rectangle((left, top, right, bottom), 10, colour)
    draw.text(((left+right)//2, (top+bottom)//2), label, ink, ImageFont.truetype(bold, 26), anchor="mm")
plan.save(folder / "Warehouse 2.png")

# Embed just the glyphs in use, including the Czech text, with a searchable text layer.
pdfmetrics.registerFont(TTFont("Body", regular))
pdfmetrics.registerFont(TTFont("Title", bold))


def paper(name, pages):
    pdf = Canvas(str(folder / name), pagesize=(595, 842), invariant=True)
    pdf.setTitle(name[:-4])
    pdf.setAuthor("Tidewell")
    for number, (title, *lines) in enumerate(pages, 1):
        pdf.setFillColor(teal)
        pdf.setFont("Title", 13)
        pdf.drawString(55, 770, "TIDEWELL    /    NORTHGATE FREIGHT")
        pdf.rect(55, 745, 485, 2, fill=1, stroke=0)
        pdf.drawString(55, 55, f"{number}   /   {len(pages)}")
        pdf.setFillColor(ink)
        pdf.setFont("Title", 28)
        pdf.drawString(55, 670, title)
        pdf.setFont("Body", 15)
        for index, line in enumerate(lines):
            assert pdf.stringWidth(line, "Body", 15) <= 485
            pdf.drawString(55, 615 - index * 26, line)
        pdf.showPage()
    pdf.save()


paper("Northgate contract 2026.pdf", [
    ("Contract", "Between Tidewell and Northgate Freight", "", "1. Seats",
     "40 seats at €40 a month each, for the depots in Hull and Sheffield.", "",
     "2. Length", "Twelve months from 1 April 2026. It renews unless somebody ends",
     "it a month before."),
    ("Přehled služeb", "Rozpis směn pro dvě pracoviště v Hullu a Sheffieldu.",
     "Cena za měsíc je 40 € za každé ze 40 míst.", "",
     "Správce může přidat pracovníka nebo převést místo na jiného člena týmu."),
    ("Délka smlouvy", "Smlouva platí dvanáct měsíců od 1. dubna 2026.",
     "Obnoví se, pokud ji některá ze stran nevypoví alespoň měsíc předem."),
])
paper("Offer for Leeds.pdf", [
    ("Twenty more seats", "For Northgate Freight, Leeds", "",
     "20 seats at €40 a month each, €800 a month together.",
     "The price holds for two years when it is signed with the renewal", "in March."),
])

# Just three parts, without a template, document properties or a thumbnail.
terms = ["Terms of the pilot",
         "1. The pilot runs for six weeks in warehouse two.",
         "2. Seats are capped at 25. More need a written yes.",
         "3. Halden pays per quarter, for the first time on 1 April.",
         "4. Either side can end it with two weeks' notice."]
body = "".join(f"<w:p><w:r><w:t>{line}</w:t></w:r></w:p>" for line in terms)
schema = "http://schemas.openxmlformats.org"
with ZipFile(folder / "Pilot terms, draft.docx", "w") as doc:
    doc.writestr(ZipInfo("[Content_Types].xml"), f"""
<Types xmlns="{schema}/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Override PartName="/word/document.xml"
    ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>""", ZIP_DEFLATED)
    doc.writestr(ZipInfo("_rels/.rels"), f"""
<Relationships xmlns="{schema}/package/2006/relationships">
  <Relationship Id="rId1" Type="{schema}/officeDocument/2006/relationships/officeDocument"
    Target="word/document.xml"/>
</Relationships>""", ZIP_DEFLATED)
    doc.writestr(ZipInfo("word/document.xml"), f"""
<w:document xmlns:w="{schema}/wordprocessingml/2006/main">
  <w:body>{body}</w:body>
</w:document>""", ZIP_DEFLATED)
