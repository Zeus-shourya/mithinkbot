"""Run after make-samples.ps1: Office writes the Windows user's name into every file.
This swaps it for a placeholder so no real name is published with the test samples."""
import glob, os, re, zipfile
import pymupdf

here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "samples")
for f in glob.glob(os.path.join(here, "*.*x")):
    with zipfile.ZipFile(f) as z:
        parts = [(i, z.read(i.filename)) for i in z.infolist()]
    with zipfile.ZipFile(f, "w", zipfile.ZIP_DEFLATED) as z:
        for info, data in parts:
            if info.filename == "docProps/core.xml":
                text = data.decode("utf8")
                data = re.sub(r"(<(dc:creator|cp:lastModifiedBy)>)[^<]*", r"\1Sample Author", text).encode("utf8")
            z.writestr(info.filename, data)
for f in glob.glob(os.path.join(here, "*.pdf")):
    d = pymupdf.open(f)
    d.set_metadata({**d.metadata, "author": "Sample Author"})
    d.del_xml_metadata()
    data = d.tobytes(garbage=3, deflate=True)
    d.close()
    with open(f, "wb") as o:
        o.write(data)
print("samples cleaned")
