// SPDX-License-Identifier: GPL-3.0-only
(function () {
  "use strict";

  function starterChanged(control, property) {
    if (window.K2 && typeof window.K2.RaisePropertyChanged === "function") {
      window.K2.RaisePropertyChanged(control, property);
    }
  }

  function starterLoadStyles(control, parent) {
    if (!control.ControlType) control.ControlType = "rsx-table-rows";
    if (!Array.isArray(control.DesigntimeStyleFileNames) || control.DesigntimeStyleFileNames.length === 0) {
      control.DesigntimeStyleFileNames = ["control-designtime.css"];
    }
    if (!Array.isArray(control.RuntimeStyleFileNames)) control.RuntimeStyleFileNames = [];
    const styles = window.SourceCode && window.SourceCode.Forms && window.SourceCode.Forms.ControlStyles;
    return styles && typeof styles.loadStyleResources === "function"
      ? Promise.resolve(styles.loadStyleResources(control, parent))
      : Promise.resolve();
  }

  function templateDescendants(table){
    const selector='.controlwrapper[controltype="Table"]';
    const inside=Array.from(table.querySelectorAll(".controlwrapper"));
    const children=inside.filter(el=>el.matches(selector)&&Array.from(el.parentElement.children)
      .some(c=>c.matches('.controlwrapper[controltype="rsx-table-rows"]')&&!!(c.compareDocumentPosition(el)&4)));
    return inside.filter(el=>!children.some(t=>t===el||t.contains(el)));
  }
  /* SETTINGS_EDITOR */
  if (!window.customElements.get("rsx-table-rows")) {
    window.customElements.define("rsx-table-rows", class RepeaterDesign extends K2BaseControl {
      constructor() {
        super();
        this._value = "";
        this._width = "100%";
        this._height = "150px";
        this._isVisible = true;
        this._isEnabled = true;
        this._isReadOnly = false;
        this._tabIndex = "0";
        this._rendering = false;
      }
      static get observedAttributes() {
        return ["controlstyle", "name", "controltype", "value", "rowschema", "savebuttons", "width", "height", "isvisible", "isenabled", "isreadonly", "tabindex"];
      }
      get SaveButtons(){return this._saveButtons||""}
      set SaveButtons(value){this._saveButtons=String(value??"").trim();starterChanged(this,"SaveButtons")}
      get RowSchema(){return this._schema||""}
      set RowSchema(v){this._schema=String(v??"").trim(); this._refresh?.(); starterChanged(this,"RowSchema")}
      get Value() { return this._value; }
      set Value(value) { this._value = value == null ? "" : String(value); this.render(); starterChanged(this, "Value"); }
      get Width() { return this._width; }
      set Width(value) { this._width = value || "100%"; this.style.width = this._width; starterChanged(this, "Width"); }
      get Height() { return this._height; }
      set Height(value) { this._height = value || "150px"; this.style.height = this._height; starterChanged(this, "Height"); }
      get IsVisible() { return this._isVisible; }
      set IsVisible(value) { this._isVisible = value === true || value === "true"; this.style.display = this._isVisible ? "block" : "none"; starterChanged(this, "IsVisible"); }
      get IsEnabled() { return this._isEnabled; }
      set IsEnabled(value) { this._isEnabled = value === true || value === "true"; starterChanged(this, "IsEnabled"); }
      get IsReadOnly() { return this._isReadOnly; }
      set IsReadOnly(value) { this._isReadOnly = value === true || value === "true"; starterChanged(this, "IsReadOnly"); }
      get TabIndex() { return this._tabIndex; }
      set TabIndex(value) { this._tabIndex = value == null ? "0" : String(value); starterChanged(this, "TabIndex"); }
      connectedCallback() {
        super.connectedCallback();
        this.style.display=this._isVisible?"block":"none";
        this.render();
      }
      disconnectedCallback() {
        clearTimeout(this._offer);
        this._dialog?.remove();this._dialog=null;
        this._watch?.disconnect();
        super.disconnectedCallback();
      }
      attributeChangedCallback(name,oldValue,newValue) {
        super.attributeChangedCallback(name,oldValue,newValue);
        const prop={rowschema:"RowSchema",savebuttons:"SaveButtons",value:"Value",width:"Width",isvisible:"IsVisible",isenabled:"IsEnabled",isreadonly:"IsReadOnly",tabindex:"TabIndex"}[name];
        if(prop)this[prop]=newValue;
      }
      offerTable(wrapper,cell) {
        // Only an actual Toolbox drop in an empty body cell may initiate insertion.
        // Never synthesize clicks or confirm a dialog on the designer's behalf.
        if(!this.isConnected || this._offered || wrapper.hasAttribute("data-options") ||
           wrapper.getAttribute("itemtype")!=="control" || wrapper.parentElement!==cell ||
           !cell.closest("#bodySection") || cell.querySelectorAll(":scope > .controlwrapper").length!==1 ||
           document.querySelector("#InsertTableLayoutDialog,.modalizer"))return;
        const forms=window.SourceCode?.Forms,view=forms?.Designers?.View;
        const table=forms?.Controls?.Web?.TableBehavior?.prototype;
        if(!table?._tablePopup || !window.jQuery || view?.ViewDesigner?._getViewType?.()!=="Capture" ||
           !view.DragDrop?._newControlIds?.includes(wrapper.id) ||
           !wrapper.classList.contains("selectedobject") || !view.isViewChanged)return;
        this._offered=true;
        try {
          table._tablePopup(window.jQuery(cell),{itemtype:"layoutcontainer",name:"Table",
            friendlyname:"Table",dragtype:"external",section:"bodySection"},view);
        }catch(error){
          console.warn("RSX Table Rows: insert a Table from Layout.",error);
        }
      }
      render() {
        if(!this.isConnected)return;
        const root=this._shadow=this.shadowRoot||this.attachShadow({mode:"open"});
        if(!this._header){
          this._header=document.createElement("header");
          this._header.innerHTML='<strong>Repeating section</strong><span>Row template</span><small role="status"></small>';
          root.append(this._header);
          starterLoadStyles(this,root).then(()=>this.ready(),()=>this.ready());
        }
        const wrapper=this.closest('.controlwrapper[controltype="rsx-table-rows"]');
        const cell=wrapper?.closest(".editor-cell");
        if(!cell)return;
        // Keep the Configure button above this wrapper’s overlay and below K2 dialogs.
        wrapper.style.isolation="isolate";
        if(!this._header.querySelector("button"))addSettings(this,wrapper);
        const refresh=()=>{
          const items=Array.from(cell.children).filter(e=>e.matches(".controlwrapper"));
          const after=items.slice(items.indexOf(wrapper)+1);
          const table=after.find(e=>e.matches('[controltype="Table"]'));
          const own=selector=>Array.from(table?.querySelectorAll(selector)||[]).filter(el=>el.parentElement.closest('.controlwrapper[controltype="Table"]')===table);
          const cells=own(".editor-cell").length;
          const fields=table?templateDescendants(table).filter(el=>el.getAttribute("controltype")!=="Table").length:0;
          const status=this._header.querySelector("small");
          const text=!table?"Drag a Table here from Layout":after.length!==1?
            "Move the other controls inside the table":fields?
            cells+(cells===1?" cell · ":" cells · ")+fields+(fields===1?" control":" controls"):"Drop controls into the cells below";
          let hint=text;
          try{
            const config=JSON.parse(this.RowSchema||"{}");
            if(fields&&after.length===1)hint=fields+(fields===1?" control":" controls")+"  ·  "+(config.max==null?(config.min??1)+"+ rows":(config.min??1)+"–"+config.max+" rows")+(config.summaries?.length?"  ·  "+config.summaries.length+(config.summaries.length===1?" total":" totals"):"");
          }catch{hint="Check Row schema"}
          if(status.textContent!==hint)status.textContent=hint;
          this._header.classList.toggle("empty",!table);
          this._header.classList.toggle("warning",!!table && after.length!==1);
        };
        this._watch?.disconnect();
        this._refresh=refresh;
        this._watch=new MutationObserver(refresh);
        this._watch.observe(cell,{childList:true,subtree:true});
        refresh();
        clearTimeout(this._offer);
        this._offer=setTimeout(()=>this.offerTable(wrapper,cell),350);
      }
      ready(){
        this._hasRendered=true;
        this.dispatchEvent(new Event("Rendered"));
      }
    });
  }
}());
