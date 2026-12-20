# NTX Repeating Section

This control adds Nintex Forms for SharePoint style repeating sections to K2. No need to create relational data models for master-detail sceanrios.

**[Download the control ZIP](https://github.com/lowcodelegend/NTX-Repeating-Section/releases/download/v1.0.0-rc.6/NTX-Repeating-Section-1.0.0-rc.6.zip)** · Version 1.0.0-rc.6 

## Get started

1. Upload the ZIP in **K2 Management → Custom Controls**.
2. In an Item View, select the field that will hold the rows and choose **Change Control → NTX Repeating Section**. Use a long text field with enough room for all the rows.
3. Add a **Table** inside the section. Drag in the controls for one row, such as Date, Description and Amount. Give each one a unique name.
4. Click **Configure** to set row limits, required fields, totals and which save buttons should check the rows. Choose **Apply changes**, then save the View.

If you're migrating a Nintex SharePoint Form the [LowCodeLegend AI K2 skill](https://github.com/lowcodelegend/Nintex-K2-Skill) can help you rebuild a Nintex form in K2 SmartForms and use this control for its repeating sections. Give it the original form definition and a sample item.

## Compatibility matrix

| Feature | What you can use |
| --- | --- |
| Rows | Add, remove and reorder rows. |
| Fields | Text boxes, text areas, dates, fixed dropdown choices and labels. |
| Validation | Required fields, unique values, number limits and decimal places. Selected save buttons in the same View check the rows. Other ways of saving need their own checks. |
| Rules and calculations | Show, enable or require a field based on another value in the row. Calculate quantity × price, add totals and compare them with a budget. |
| Nintex Forms for SharePoint | Read and write simple repeating section XML. Rebuild the layout and rules in K2. Nested or namespaced XML isn't supported. |
| Unsupported controls | Lookup and cascading dropdowns, people pickers, rich text, file uploads inside rows, nested tables and nested repeating sections. |
| Unsupported rules | Running custom JavaScript, calling external services or freely referencing other rows from a repeating section rule. |
| Still to verify | Multiple sections on one View, keyboard-only use, other browsers and regional formats, and compatibility across K2 upgrades. |

## Checking compatibility after a K2 upgrade

Run [K2ReleaseCompatibilityTest.ps1](K2ReleaseCompatibilityTest.ps1) before and after upgrading, using the same test record with at least one valid row. It checks that the control loads and the rows pass validation. It doesn't save the record.

With Node.js 22 or later installed, sign in to K2 in a separate Edge test profile started with remote debugging on localhost port 9342. In PowerShell, replace the example address with your test form link.

```powershell
.\K2ReleaseCompatibilityTest.ps1 -FormUrl 'https://k2.example.com/Runtime/Runtime/Form/Timesheet/?item=1'
```

The RC6 download still limits sections to 80 rows and 63,000 XML characters. The latest source removes both defaults. Your storage field and any maximum you set still apply.

Licensed under [GPL version 3 only](LICENSE).
