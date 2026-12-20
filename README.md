# NTX Repeating Section

Let people add as many lines as they need to a K2 SmartForm. For example, an employee can enter several expenses on one claim and see the total update as they go.

The rows are saved together in one field. If you already use a repeating section in Nintex Forms for SharePoint, you can keep the same list column and read existing rows in K2.

**[Download the control ZIP](https://github.com/lowcodelegend/NTX-Repeating-Section/releases/download/v1.0.0-rc.6/NTX-Repeating-Section-1.0.0-rc.6.zip)** · Version 1.0.0-rc.6 · Preview

## Get started

1. Ask your K2 administrator to upload the ZIP in **K2 Management → Custom Controls**.
2. In an Item View, select the field that will hold the rows and choose **Change Control → NTX Repeating Section**. Use a long text field with enough room for all the rows.
3. Add a **Table** inside the section. Drag in the controls for one row, such as Date, Description and Amount. Give each one a unique name.
4. Click **Configure** to set row limits, required fields, totals and which save buttons should check the rows. Choose **Apply changes**, then save the View.

If you're using an existing list, match each **XML field name** and **Stored type** to the original repeating section. Try loading, editing and reopening a copy of an existing item before using live data.

## Compatibility matrix

| Feature | What you can use |
| --- | --- |
| Rows | Add, remove and reorder up to 80 rows. All rows together must fit within 63,000 characters, including the XML that stores them. |
| Fields | Text boxes, text areas, dates, fixed dropdown choices and labels. |
| Validation | Required fields, unique values, number limits and decimal places. Selected save buttons in the same View check the rows. Other ways of saving need their own checks. |
| Rules and calculations | Show, enable or require a field based on another value in the row. Calculate quantity × price, add totals and compare them with a budget. |
| Nintex Forms for SharePoint | Read and write simple repeating section XML. Rebuild the layout and rules in K2. Nested or namespaced XML isn't supported. |
| Unsupported controls | Lookup and cascading dropdowns, people pickers, rich text, file uploads inside rows, nested tables and nested repeating sections. |
| Unsupported rules | Running custom JavaScript, calling external services or freely referencing other rows from a repeating section rule. |
| Still to verify | Multiple sections on one View, keyboard-only use, other browsers and regional formats, and compatibility across K2 upgrades. |

Tested with K2 5.1022.26349.2 and Microsoft Edge 159. This preview is intended for evaluation in a test environment.

## Moving from Nintex Forms?

If you're considering K2, the [LowCodeLegend K2 skill](https://github.com/lowcodelegend/Nintex-K2-Skill) can help you rebuild a Nintex form in K2 SmartForms and use this control for its repeating sections. Give it the original form definition and a sample item with the personal information removed.

## Changes welcome

Found a problem or have an idea? [Open an issue](https://github.com/lowcodelegend/NTX-Repeating-Section/issues) with your K2 version and a short example. Pull requests are welcome too.

Licensed under [GPL version 3 only](LICENSE). Based on the [Nintex K2 Skills](https://github.com/lowcodelegend/Nintex-K2-Skill) Web Component starter, revision `121dc69d8bb680d03b690d7255832e28104ea3ea`.
