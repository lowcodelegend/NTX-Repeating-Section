# NTX Repeating Section

This control adds Nintex Forms for SharePoint style repeating sections to K2. No need to create relational data models for master-detail scenarios.

**[Download the control ZIP](https://github.com/lowcodelegend/NTX-Repeating-Section/releases/download/v1.0.0-rc.7/NTX-Repeating-Section-1.0.0-rc.7.zip)** · Version 1.0.0-rc.7

## Get started

1. Upload the ZIP in **K2 Management → Custom Controls**.
2. In an Item View, select the field that will hold the rows and choose **Change Control → NTX Repeating Section**. Use a long text field with enough room for all the rows.
3. Add a **Table** inside the section. Drag in the controls for one row, such as Date, Description and Amount. Give each one a unique name.
4. Click **Configure** to set row limits, required fields, totals and which save buttons should check the rows. Choose **Apply changes**, then save the View.

If you're migrating a Nintex SharePoint Form the [LowCodeLegend AI K2 skill](https://github.com/lowcodelegend/Nintex-K2-Skill) can help you rebuild a Nintex form in K2 SmartForms and use this control for its repeating sections. Give it the original form definition and a sample item.

## Compatibility matrix

| Feature | What you can use |
| --- | --- |
| Rows | Add, remove and reorder rows. Leave **Maximum rows** blank for no built-in limit. Existing row limits still apply until you clear them. The control no longer caps XML size, but the field you save to may have a limit. |
| Fields | Text boxes, text areas, dates, fixed dropdown choices and labels. |
| Validation | Required fields, unique values, number limits and decimal places. Selected save buttons in the same View check the rows. Other ways of saving need their own checks. |
| Rules and calculations | Show, enable or require a field based on another value in the row. Calculate quantity × price, add totals and compare them with a budget. |
| Nintex Forms for SharePoint | Read and write simple repeating section XML. Rebuild the layout and rules in K2. Nested or namespaced XML isn't supported. |
| Unsupported controls | Lookup and cascading dropdowns, people pickers, rich text, file uploads inside rows, nested tables and nested repeating sections. |
| Unsupported rules | Running custom JavaScript, calling external services or freely referencing other rows from a repeating section rule. |
| Still to verify | Multiple sections on one View, keyboard-only use, other browsers and regional formats, and compatibility across K2 upgrades. |

## Checking compatibility with a K2 upgrade

Run the same check **before and after upgrading K2**. Use a test form that opens an existing record with at least one valid row. Keep the record and control version the same for both runs so you can see what changed.

1. Download [K2ReleaseCompatibilityTest.ps1](https://github.com/lowcodelegend/NTX-Repeating-Section/releases/download/v1.0.0-rc.7/K2ReleaseCompatibilityTest.ps1). You'll need Windows, Microsoft Edge and Node.js 22 or later.
2. In PowerShell, start a separate Edge test profile with the first command below. Sign in to K2 in that window and open the test record.
3. From the folder where you saved the script, run the second command with your own form URL. Keep the quotes around the URL.

```powershell
& "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe" --remote-debugging-port=9342 --user-data-dir="$env:LOCALAPPDATA\NTX-Edge-Test"

.\K2ReleaseCompatibilityTest.ps1 -FormUrl 'https://k2.example.com/Runtime/Runtime/Form/Timesheet/?item=1'
```

**What a pass means** — Edge fetched the control's script and styles without using its cache, the section opened with rows, and those rows passed validation. To check Designer too, add `-ViewId` followed by the View's GUID from its Designer URL. This checks that **Configure** appears.

**If a check fails**, first confirm you're signed in, the record opens and its rows are valid. If it still fails, include the failed check and both K2 build numbers when [reporting the issue](https://github.com/lowcodelegend/NTX-Repeating-Section/issues).

The script doesn't save your record. To check saving, use a disposable copy, add a row, change a value, then save and reopen. Confirm that the rows and totals match. Close the test browser when you're done.

Licensed under [GPL version 3 only](LICENSE).
