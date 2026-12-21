# NTX Repeating Section

This control adds Nintex Forms for SharePoint style repeating sections to K2. No need to create relational data models for master-detail scenarios.

**Version 1.0.0-rc.18** · [Published releases and downloads](https://github.com/lowcodelegend/NTX-Repeating-Section/releases) · [Compatibility matrix](#compatibility-matrix)

## Get started

1. For this release candidate, upload `NTX-Repeating-Section-1.0.0-rc.18.zip` in **K2 Management → Custom Controls**. If you have the distribution ZIP, extract the control ZIP first.
2. In an Item View, select the field that will hold the rows and choose **Change Control → NTX Repeating Section**. Use a long text field with enough room for all the rows.
3. Add a **Table** inside the section. Drag in the controls for one row, such as Date, Description and Amount. Give each one a unique name.
4. Click **Configure** to set row limits, required fields, totals and which save buttons should check the rows. Choose **Apply changes**, then save the View.

If you're migrating a Nintex form for SharePoint, the [LowCodeLegend AI K2 skill](https://github.com/lowcodelegend/Nintex-K2-Skill) can help you rebuild a Nintex form in K2 SmartForms and use this control for its repeating sections. Give it the original form definition and a sample item.

## Native multiplication in RC13

For a K2 Data Label with a native expression such as `Amount * Qty`, open **Configure → Add total** and tick the label under **Sum these fields**. The control maps the calculation automatically. Either input can be a whole number or decimal. Text Boxes containing numeric values can keep their existing XML types. Each row is rounded to two decimal places before summing.

For fractional quantities, check that the K2 input accepts decimals. Native labels can show more decimal places than the amount saved in each row.

## Data Label totals in RC12

In **Configure**, select a Data Label and choose **Customize field → Stored type → Number**. Use two decimal places for currency. Under **Add total**, select the label in **Sum these fields**. You can set this up before the calculation exists.

To calculate each row, select the label again, enable **Calculate this field** and enter `[Qty] * [Unit]`. You can also supply the value through a supported row transfer. For older XML that lacks the new field, select **Allow older rows without this field**. Unmapped labels stay display only.

## What’s new in RC11

RC11 adds nested sections, linked lookups, more native K2 controls and new rules in Designer. If you’re upgrading, save a copy of your View and try the changes in a test environment first.

- **Fill in a price.** Give a row Drop-Down List a SmartObject data source. Under **Configure**, choose the dropdown, customise the field and choose **Copy a property**. Pick the price property and a Text Box in the same row.
- **Calculate an amount.** Choose the destination Text Box, set its stored type to Number and choose **Calculate this field**. Try `ROUND([Hours] * [UnitPrice] * (1 - [Discount] / 100), 2)`. Insert fields using their K2 names.
- **Check a budget.** Choose **Add rule → Reject the section**. Enter a message and a condition such as `SUM([Amount]) > [View.Budget]`. For a row condition, try `[Urgent] OR ([Hours] >= 4 AND [Discount] > 0)`.
- **Read a record.** Add a K2 Button to the row. Give it one synchronous **Execute a SmartObject method** action that maps row inputs to a method and returns data to separate row fields. In **Configure → Actions**, optionally run it when an input changes. Choose a read-only lookup for automatic use.
- **Add a child section.** Drop another section and its own Table into a parent cell. Configure each section separately. Put save checks on the outer section and display child totals inside the child section.
- **Group related fields.** Add a second Table inside the template. Under **Groups**, add a heading and choose whether to show a border. A rule can hide the whole group when it doesn't apply.

### SharePoint row attachments in RC15

1. Add a **File Attachment** to the row. Place a Text Box for the SharePoint list item ID outside the section in the same View.
2. Open **Configure**, select your file field and choose **Use SharePoint attachments**. For an existing mapping, set **Storage provider** to **SharePoint list**.
3. Search for the list name, choose its **Attachments** SmartObject and select the ID Text Box under **Record key**. The provider checks for the standard **Add Attachment** and **Get Attachment** methods. Use the ID of the item in that same list.
4. To queue files on a new item, enable **Allow file selection before the first save** and follow the save steps below. Apply changes and save the View.

Designer adds two K2 method bindings to the section. Leave these generated rules enabled. The control executes the bound methods directly through SmartForms. No upload or download buttons or filename Text Box are needed. Test these bindings when upgrading K2 or moving a View between environments.

Use one SharePoint attachment store per outer section and unique filenames across the item. The XML contains semicolon-separated filenames. Removing a link leaves the file on the item. SQL and SmartBox providers are not included.

### Existing K2 button rules

Add a File Attachment to the row. Outside the section, put two Text Boxes for the record key and the returned file name, plus two K2 Buttons. Give each button one synchronous SmartObject action.

| Button | Inputs | Output |
| --- | --- | --- |
| Upload | Record key and row File Attachment | Stored name to the file name Text Box |
| Download | Record key and file name | File to the row File Attachment |

In **Configure → your file field**, choose **Use detected attachment rules** if offered. Otherwise select **K2 button rules** under **Storage provider** and select the controls above. Helper buttons and the file name field can be hidden. Use unique filenames without semicolons. On existing records, upload uses the current record key. Save the record to keep the links. Unlinking a file leaves it in storage.

### Select files before the first save

Choose **Allow file selection before the first save** on upload-enabled fields in the outer section. To use it, leave the record key empty on a new form and configure these K2 rules.

1. Validate the section, create the parent record and return its ID to the record key Text Box. Keep the View open and leave the repeater value in place.
2. After Create succeeds, run **Upload pending attachments** on the section. Changing the key alone never starts an upload.
3. On **Attachments ready**, update the same record with the section value. Close or navigate only after that update succeeds. The event also fires when there were no files to upload.
4. On **Attachment upload failed**, keep the ID and form open. Fix the issue and retry the upload method on that item. If K2 timed out, check storage before reloading or retrying. If only the final update failed, retry that update.

Files waiting for upload live in the open page. Removing a pending file or row, reloading the page or replacing the section value discards that selection. Only confirmed filenames enter the XML. An unsuccessful update or cancelled edit can leave files in storage. Parent creation, uploads and the final update are separate operations.

## Validation

To require a row field, select the template control in a K2 View or Form validation rule. K2 checks each row and highlights the fields that need attention. A Text Box can also use a K2 validation pattern. Keep the section's save buttons configured for checks such as numeric limits and duplicate values. Form-level save actions need separate checks for those limits. Conditional validation group entries are not supported.

For a form with several submit paths, test each path. The candidate introduces [K2 control methods and events](https://help.nintex.com/en-US/nintexautomation/userguide/current/Content/Create/K2Designer/Controls/CustomControl/CustomControls.htm). After installing it, try **Validate rows** and put the save action under **Rows passed validation**. For several sections, check each one before saving. **Add a row** follows the same permissions and limits as the visible button. For feedback when a row needs attention, use **Rows failed validation**. The row and validation commands were tested through saved K2 rules. The SharePoint provider also uses the SmartForms runtime action API.

## Linked dropdowns

Give each Drop-Down List a SmartObject list method, an ID as the value and a name to display. On each child, enable **Filter the data according to another control’s value**. Choose the parent and join its ID to the matching field on the child list.

- **Three levels** — Filter City by Country, then District by City. Changing Country clears both selections in that row.
- **Several children** — Choose Category as the parent for both Product and Supplier.
- **Several selections** — Use a [Multi-Select](https://help.nintex.com/en-US/k2five/UserGuide/current/Content/Create/K2Designer/Controls/MultiSelect/MultiSelectControl.htm) as the child of Category. A row can hold several Product IDs. Changing its category clears those choices. Use a Drop-Down List for the parent.
- **Shared filter** — Put Department outside the row Table in the same View. Choose it as the parent of Cost Centre inside the Table. On opening a record, the rows wait for the department list and restore each saved choice. Changing Department clears Cost Centre in every row. Wait for the dropdown to unlock before changing it again. If a rule changes it during loading, select the department again before saving.

Keep the generated rules and use String for the row lookup IDs in **Configure**. Select the View’s save buttons so an incomplete lookup blocks saving. For SharePoint, try **Get List Items Without Lookup Values** if filtering a lookup by ID returns no matches. Replace unavailable selections before saving.

## Compatibility matrix

This comparison covers **Nintex Forms for SharePoint** and **NTX Repeating Section 1.0.0-rc.18**. Earlier candidates support fewer features. Supported means the specified use is available. Partial means there are restrictions. Requires migration means you need to rebuild the behaviour in K2. A K2 rule or storage service is required where indicated.

We tested RC11 in private Edge sessions on **K2 5.1022.26349.2**. The demo was upgraded from 1.0.0-rc.6 using the existing control registration. We created a two-row item through K2, edited it in Nintex, then updated it again in K2. Both forms reopened the nested tasks, two people and two different lookup IDs with the same name. Both files stayed on the right rows. A separate expense claim kept all nine fields in each of three rows. RC11 reopened both records for comparison. A clean installation and other K2 builds still need testing.

### 1. Controls

| Nintex Forms capability | NTX | What to use in K2 |
| --- | --- | --- |
| Single-line text | Supported | Text Box |
| Multiline text | Supported | Text Area |
| Numbers and currency | Supported | Numeric fields with precision and range checks |
| Date | Supported | Calendar |
| Date and time | Supported | Calendar with a date and time. Use the same local time convention in both forms. |
| Yes/No | Supported | Check Box |
| Single-choice dropdown | Supported | Drop-Down List |
| Radio buttons | Supported | Radio Button List with fixed choices |
| Multiple-choice checkboxes | Supported | Check Box List with fixed choices |
| List lookup | Supported | Single-select SmartObject list |
| Cascading dropdowns | Supported | Three levels, sibling lists and a shared parent in the same View. A row dropdown can also filter a Multi-Select. |
| Multi-select lookup | Supported | Multi-Select with a direct SmartObject list and unique IDs. It can be the last step in a cascade. |
| People picker | Supported | Type a unique name and press Tab, or use Search to choose between matches. With SharePoint GetUsers, All fields searches the display fields, login and email when available. Store SharePoint login names. Turn off Save as XML. For several people, enable Allow Multiple and use a semicolon delimiter. |
| Calculated value | Supported | Use a section formula in a Text Box or Data Label. Data Labels also support native multiplication |
| Label | Supported | Label or Data Label. Map a numeric Data Label to include it in totals |
| Image | Supported | Static Picture from the row template, including its alternative text |
| Hyperlink | Partial | Use a read-only K2 Hyperlink in the Table with fixed text and a fixed HTTP or HTTPS address. |
| Rich text | Partial | Basic formatting and lists in K2. Choose plain text for a [shared Nintex multiline field](https://help.nintex.com/en-US/nintex2019/5.1.1/sp2019/Forms/Controls/Controls.RepeatingSection.htm). |
| Attachments per row | Partial | Select a SharePoint Attachments SmartObject or use K2 button rules. The row flags blocked file types and oversized files at selection. Server checks still apply during upload. Deferred uploads require a create and update sequence. Unlinking keeps the stored file. |
| SQL request | Partial | Connect a SmartObject list or call a mapped method through a K2 Button |
| Web request | Partial | Use a SmartObject that exposes the service. Direct HTTP calls are outside the control. |
| Panel | Partial | Add another Table inside the row. Give it a heading and use rules to show, disable or highlight the group. |
| Nested repeating section | Partial | Place a second section and Table inside a row. Tested with two levels. |
| Other custom web components | Partial | Choose **Repeat text value** for an unbound K2 component with a text Value, a Changed event and standard properties. Tested with a sample component. Verify your own component before use. Custom properties, data binding and K2 rules on the child are excluded. |

### 2. Rules and business logic

| User story | NTX | How it works |
| --- | --- | --- |
| Make a field required | Supported | Configure or use a native validation group |
| Validate against a pattern | Supported | Native Text Box pattern |
| Conditionally require a field | Supported | Same-row condition |
| Conditionally hide or disable a field | Supported | Same-row condition |
| Prevent duplicate entries across rows | Supported | Mark a field unique |
| Calculate quantity × unit price | Supported | Integer quantity and a decimal rate |
| Sum values across rows | Supported | Section totals |
| Count rows | Supported | Choose **Add total → Calculation → Count rows** to display the count or write it to a View field |
| React to adding, moving or removing a row | Supported | In Rule Designer choose **Row added**, **Row moved** or **Row removed** on the section. Read the section’s XML for the updated order. |
| Compare section total against a budget | Supported | Use a limit field in the View |
| Populate a field from a fixed choice | Supported | Map choices to a Text Box |
| Populate fields from a selected SmartObject record | Supported | Map one or more returned properties to Text Boxes in the same row |
| Arithmetic expressions | Supported | Use operators, brackets, IF and ROUND. Calculated Text Boxes are read-only. |
| Compound AND/OR conditions | Supported | Combine comparisons and group them with parentheses |
| Conditional formatting | Partial | Highlight a field or group and display a message when the condition is met |
| Execute a SmartObject method when a row changes | Partial | One synchronous Button action with row inputs and Text Box or Text Area outputs. Choose an input to trigger it. |
| Reference form controls in row rules | Partial | Reference a Text Box, Check Box or Drop-Down List in the same View |
| Complex cross-row validation | Supported | Check duplicates across several fields, conditional totals and section limits |
| Custom Nintex JavaScript | Requires migration | Review and rebuild separately. The control never executes imported scripts. |

### 3. Repeating section behaviour

| Capability | NTX | Notes |
| --- | --- | --- |
| Add rows | Supported | Add line |
| Delete rows | Supported | Remove |
| Reorder rows | Supported | Move up |
| Minimum rows | Supported | Zero or more |
| Maximum rows | Supported | Optional |
| Unlimited rows | Supported | Leave the maximum blank. Storage and browser limits still apply. |
| Default field values | Supported | Set values for new rows. Calendar defaults use the picker’s date or date and time setting. |
| Default row count independent of minimum | Supported | Set the starting row count for new data |
| Customise Add Row button text | Supported | Set Add button text in Configure |
| Prevent adding or deleting while allowing editing | Supported | Set add, remove and move permissions separately |
| Different behaviour in New and Edit modes | Partial | Row permissions distinguish blank input from existing XML |
| Alternating row styling | Supported | Choose an alternate row colour or supply CSS class names for the section, rows and even rows. |
| Read-only section | Supported | K2 Read Only locks editing and row changes. Reviewers can download existing files. The template’s own read-only and disabled settings survive unlocking. |
| Multiple independent repeating sections | Supported | Bind each to its own column |
| Nested repeating sections | Partial | Two levels tested. Each parent has its own child rows, validation and totals. |

### 4. Nintex XML compatibility

| Capability | NTX | Notes |
| --- | --- | --- |
| Read existing Nintex repeating section XML | Supported | Match the original field names and types |
| Write Nintex-compatible XML | Supported | RepeaterData in a long text column |
| Preserve typed field values | Supported | Mapped simple fields |
| Preserve lookup IDs | Supported | Includes different IDs sharing a label |
| Nintex and K2 sharing the same SharePoint column | Supported | Keep the original form and test a copy first |
| Date values containing time | Supported | Includes local times and Nintex’s blank date marker |
| Multi-value selections | Supported | Fixed choices and lookup ID and label pairs |
| People picker identities | Supported | Tested with one and two SharePoint login claims. Review missing accounts before saving. |
| Nested repeating XML | Supported | Inner RepeaterData saved in a string field |
| Attachment associations | Supported | Semicolon-separated names linked to SharePoint item attachments. Both forms reopened the files in the correct rows. |
| Comprehensive bidirectional editing | Partial | Both directions tested on sample records. Nintex drops extra K2-only fields on save. |

## Checking compatibility with a K2 upgrade

Run [K2ReleaseCompatibilityTest.ps1](K2ReleaseCompatibilityTest.ps1) with the same control version and test record before and after the upgrade. Use a record with at least one populated section. You'll need Windows, Edge and Node.js 22 or later.

For sites that sign you in automatically, run these commands in the test folder. The first installs the browser driver for the test only. The check uses a private headless Edge session by default and closes it afterwards.

```powershell
npm install --no-save --ignore-scripts playwright-core
.\K2ReleaseCompatibilityTest.ps1 -Headless -FormUrl 'https://k2.example.com/Runtime/Runtime/Form/Timesheet/?item=1'
```

For manual sign-in, use a dedicated Edge test profile. Run the first command, sign in, then run the second command. The script opens one background test tab at a time and closes the tab it created. Close the test browser when finished.

```powershell
& "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe" --remote-debugging-port=9342 --user-data-dir="$env:LOCALAPPDATA\NTX-Edge-Test"
.\K2ReleaseCompatibilityTest.ps1 -Port 9342 -FormUrl 'https://k2.example.com/Runtime/Runtime/Form/Timesheet/?item=1'
```

Add `-ViewId` followed by the View GUID from its Designer URL to check that **Configure** appears. Replace the example URL with your test record. If Node is installed elsewhere, pass its path with `-Node`.

**A pass** means Edge fetched the installed script and styles without using its cache, found the live sections, and validated their rows. The output lists the row counts, including child rows. The script blocks requests before calling validation. It does not submit the record.

**Check both a draft preview and a published form.** On our demo, an upgrade left stale script and style links in Runtime and Designer. If a control resource returns HTTP 500, have your K2 administrator refresh the affected application and run the checks again.

**Finish with a save check** on a disposable record. Change a selection, add a row, save and reopen. Verify the rows, attachments and totals. A pass on one build cannot establish compatibility with other K2 versions or all your rules. Include the failed step and both K2 builds when [reporting a problem](https://github.com/lowcodelegend/NTX-Repeating-Section/issues).

## Contributing

Changes are welcome. Please include a small example, your K2 build and the behaviour you expected. Leave out real account names, files and business data.

Licensed under [GPL version 3 only](LICENSE).
