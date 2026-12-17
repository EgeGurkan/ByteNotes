using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Xml.Linq;

namespace ByteNotes;

internal static class XlsxWorkbook
{
    internal static readonly string[] Columns =
    {
        "id", "title", "content", "folder", "group_id",
        "bg_style", "font_family", "font_color", "font_size",
        "pinned", "archived", "tags", "media", "attachments",
        "source_provider", "source_external_id", "local_file_path",
        "unsaved_local", "created_at", "updated_at", "deleted", "grid_json", "icon", "is_local_only", "rich_html", "rich_for", "share_json", "protect", "versions_json", "encoding", "meta_json"
    };

    private static readonly XNamespace MainNs = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    private static readonly XNamespace RelNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    private static readonly XNamespace PkgRelNs = "http://schemas.openxmlformats.org/package/2006/relationships";
    private static readonly XNamespace CtNs = "http://schemas.openxmlformats.org/package/2006/content-types";

    private static string SanitizeXml(string? input)
    {
        if (string.IsNullOrEmpty(input)) return "";
        var sb = new StringBuilder(input.Length);
        for (int i = 0; i < input.Length; i++)
        {
            char ch = input[i];
            if (char.IsHighSurrogate(ch))
            {
                if (i + 1 < input.Length && char.IsLowSurrogate(input[i + 1]))
                {
                    sb.Append(ch);
                    sb.Append(input[i + 1]);
                    i++;
                }
                continue;
            }
            if (char.IsLowSurrogate(ch)) continue;
            if (ch == '\t' || ch == '\n' || ch == '\r' || (ch >= 0x20 && ch <= 0xD7FF) || (ch >= 0xE000 && ch <= 0xFFFD))
                sb.Append(ch);
        }
        return sb.ToString();
    }

    private static string ColLetter(int index)
    {
        var s = "";
        int n = index;
        while (n >= 0)
        {
            s = (char)('A' + (n % 26)) + s;
            n = (n / 26) - 1;
        }
        return s;
    }

    internal static void WriteNotes(string xlsxPath, List<Dictionary<string, string>> rows)
    {
        var dir = Path.GetDirectoryName(xlsxPath);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        var tmpPath = xlsxPath + ".tmp";

        using (var fs = new FileStream(tmpPath, FileMode.Create, FileAccess.Write, FileShare.None))
        using (var zip = new ZipArchive(fs, ZipArchiveMode.Create))
        {
            WriteXmlEntry(zip, "[Content_Types].xml", new XDocument(
                new XElement(CtNs + "Types",
                    new XElement(CtNs + "Default", new XAttribute("Extension", "rels"), new XAttribute("ContentType", "application/vnd.openxmlformats-package.relationships+xml")),
                    new XElement(CtNs + "Default", new XAttribute("Extension", "xml"), new XAttribute("ContentType", "application/xml")),
                    new XElement(CtNs + "Override", new XAttribute("PartName", "/xl/workbook.xml"), new XAttribute("ContentType", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml")),
                    new XElement(CtNs + "Override", new XAttribute("PartName", "/xl/worksheets/sheet1.xml"), new XAttribute("ContentType", "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"))
                )));

            WriteXmlEntry(zip, "_rels/.rels", new XDocument(
                new XElement(PkgRelNs + "Relationships",
                    new XElement(PkgRelNs + "Relationship",
                        new XAttribute("Id", "rId1"),
                        new XAttribute("Type", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"),
                        new XAttribute("Target", "xl/workbook.xml"))
                )));

            WriteXmlEntry(zip, "xl/workbook.xml", new XDocument(
                new XElement(MainNs + "workbook",
                    new XAttribute(XNamespace.Xmlns + "r", RelNs),
                    new XElement(MainNs + "sheets",
                        new XElement(MainNs + "sheet",
                            new XAttribute("name", "Notes"),
                            new XAttribute("sheetId", "1"),
                            new XAttribute(RelNs + "id", "rId1"))
                    )
                )));

            WriteXmlEntry(zip, "xl/_rels/workbook.xml.rels", new XDocument(
                new XElement(PkgRelNs + "Relationships",
                    new XElement(PkgRelNs + "Relationship",
                        new XAttribute("Id", "rId1"),
                        new XAttribute("Type", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"),
                        new XAttribute("Target", "worksheets/sheet1.xml"))
                )));

            var sheetData = new XElement(MainNs + "sheetData");
            // Header row (1)
            var hdrRow = new XElement(MainNs + "row", new XAttribute("r", 1));
            for (int c = 0; c < Columns.Length; c++)
            {
                hdrRow.Add(MakeInlineCell(ColLetter(c) + "1", Columns[c]));
            }
            sheetData.Add(hdrRow);

            // Data rows (2..N)
            for (int r = 0; r < rows.Count; r++)
            {
                int rowNum = r + 2;
                var rowEl = new XElement(MainNs + "row", new XAttribute("r", rowNum));
                var dict = rows[r];
                for (int c = 0; c < Columns.Length; c++)
                {
                    dict.TryGetValue(Columns[c], out var val);
                    rowEl.Add(MakeInlineCell(ColLetter(c) + rowNum, val ?? ""));
                }
                sheetData.Add(rowEl);
            }

            WriteXmlEntry(zip, "xl/worksheets/sheet1.xml", new XDocument(
                new XElement(MainNs + "worksheet", sheetData)
            ));
        }

        File.Move(tmpPath, xlsxPath, overwrite: true);
    }

    private static XElement MakeInlineCell(string cellRef, string text)
    {
        var clean = SanitizeXml(text);
        return new XElement(MainNs + "c",
            new XAttribute("r", cellRef),
            new XAttribute("t", "inlineStr"),
            new XElement(MainNs + "is",
                new XElement(MainNs + "t",
                    new XAttribute(XNamespace.Xml + "space", "preserve"),
                    clean)));
    }

    private static void WriteXmlEntry(ZipArchive zip, string entryName, XDocument doc)
    {
        var entry = zip.CreateEntry(entryName, CompressionLevel.Optimal);
        using var stream = entry.Open();
        using var writer = new StreamWriter(stream, new UTF8Encoding(false));
        doc.Save(writer, SaveOptions.DisableFormatting);
    }

    internal static List<Dictionary<string, string>> ReadNotes(string xlsxPath)
    {
        var result = new List<Dictionary<string, string>>();
        if (!File.Exists(xlsxPath)) return result;

        using var fs = new FileStream(xlsxPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        using var zip = new ZipArchive(fs, ZipArchiveMode.Read);
        var entry = zip.GetEntry("xl/worksheets/sheet1.xml");
        if (entry == null) return result;

        XDocument doc;
        using (var s = entry.Open()) doc = XDocument.Load(s);

        var rows = doc.Descendants(MainNs + "row").ToList();
        if (rows.Count < 2) return result;

        var headers = new List<string>();
        foreach (var cell in rows[0].Elements(MainNs + "c"))
        {
            headers.Add(ReadCellText(cell));
        }

        for (int i = 1; i < rows.Count; i++)
        {
            var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var cells = rows[i].Elements(MainNs + "c").ToList();
            for (int c = 0; c < cells.Count && c < headers.Count; c++)
            {
                dict[headers[c]] = ReadCellText(cells[c]);
            }
            if (dict.TryGetValue("id", out var idVal) && !string.IsNullOrWhiteSpace(idVal))
            {
                result.Add(dict);
            }
        }
        return result;
    }

    private static string ReadCellText(XElement cell)
    {
        var isEl = cell.Element(MainNs + "is");
        if (isEl != null) return string.Concat(isEl.Descendants(MainNs + "t").Select(t => t.Value));
        var vEl = cell.Element(MainNs + "v");
        return vEl?.Value ?? "";
    }
}
