// SPDX-License-Identifier: GPL-3.0-only
(function () {
  "use strict";

  // Keep the manifest IDs for DOM consumers. K2 5.1022 can bind a
  // Designer rule to the display name instead. Notify that name only
  // for an exact binding on this instance, including its Form prefix.
  const eventLabels=/* EVENT_LABELS */{};
  function raiseSectionEvent(control,id){
    control.dispatchEvent(new Event(id));
    const label=eventLabels[id];
    if(!label||label===id||!control.isConnected||!control.id||typeof formBindingXml==="undefined")return;
    for(const binding of formBindingXml?.getElementsByTagName("Event")||[]){
      if(binding.getAttribute("SourceID")===control.id&&binding.querySelector("Name")?.textContent===label){
        control.dispatchEvent(new Event(label));
        break;
      }
    }
  }

  function starterChanged(control, property) {
    if (window.K2 && typeof window.K2.RaisePropertyChanged === "function") {
      window.K2.RaisePropertyChanged(control, property);
    }
  }

  function starterLoadStyles(control, parent) {
    if (!control.ControlType) control.ControlType = "rsx-table-rows";
    if (!Array.isArray(control.RuntimeStyleFileNames) || control.RuntimeStyleFileNames.length === 0) {
      control.RuntimeStyleFileNames = ["control-runtime.css"];
    }
    if (!Array.isArray(control.DesigntimeStyleFileNames)) control.DesigntimeStyleFileNames = [];
    const styles = window.SourceCode && window.SourceCode.Forms && window.SourceCode.Forms.ControlStyles;
    return styles && typeof styles.loadStyleResources === "function"
      ? Promise.resolve(styles.loadStyleResources(control, parent))
      : Promise.resolve();
  }

  if (!window.customElements.get("rsx-table-rows")) {
    window.customElements.define("rsx-table-rows", class NativeLines extends K2BaseControl {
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
      set RowSchema(v){this._schema=String(v??"").trim(); starterChanged(this,"RowSchema")}
      get Value() { return this._value; }
      set Value(v){const value=String(v??"");if(value===this._value&&!this._loading)return;this._value=value;this.redraw?.()}
      get Width() { return this._width; }
      set Width(value) { this._width = value || "100%"; this.style.width = this._width; starterChanged(this, "Width"); }
      get Height() { return this._height; }
      set Height(value) { this._height = value || "150px"; this.style.minHeight = this._height; starterChanged(this, "Height"); }
      get IsVisible() { return this._isVisible; }
      set IsVisible(value) { this._isVisible = value === true || value === "true"; this.style.display = this._isVisible ? "block" : "none"; this._rows?.sync(); starterChanged(this, "IsVisible"); }
      get IsEnabled() { return this._isEnabled; }
      set IsEnabled(value) { this._isEnabled = value === true || value === "true"; this._rows?.sync(); starterChanged(this, "IsEnabled"); }
      get IsReadOnly() { return this._isReadOnly; }
      set IsReadOnly(value) { this._isReadOnly = value === true || value === "true"; this._rows?.sync(); starterChanged(this, "IsReadOnly"); }
      get TabIndex() { return this._tabIndex; }
      set TabIndex(value) { this._tabIndex = value == null ? "0" : String(value); this._rows?.sync(); starterChanged(this, "TabIndex"); }

      // K2's inline validation tooltip receives the component itself and uses
      // these jQuery methods for styling and positioning. Keep this bridge
      // local to this element. It never changes a K2 or jQuery prototype.
      attr(...args){return window.jQuery(this).attr(...args)}
      addClass(name){return window.jQuery(this).addClass(name)}
      removeClass(name){return window.jQuery(this).removeClass(name)}
      offset(){return window.jQuery(this).offset()}
      outerWidth(){return window.jQuery(this).outerWidth()}
      outerHeight(){return window.jQuery(this).outerHeight()}
      // The K2 validation adapter calls Validate, while a configured control
      // method is dispatched by name. Only the explicit method raises events.
      Validate(){
        if(this._loading||this._rowTemplate||!this.isConnected)return false;
        try{return this.validate?.()===true}catch{return false}
      }
      validateRows(){
        if(this._reporting||this._rowTemplate||!this.isConnected)return;
        this._reporting=true;
        try{raiseSectionEvent(this,this.Validate()?"RowsValid":"RowsInvalid")}
        finally{this._reporting=false}
      }
      addRow(){
        if(!this._loading&&!this._raisingRow&&this._isVisible&&this._isEnabled&&!this._isReadOnly)
          this._rows?.addRow();
      }
      uploadAttachments(){return uploadPendingFiles(this)}
      execute(info){
        switch(info?.methodName){
          case "validateRows":return this.validateRows();
          case "uploadAttachments":return this.uploadAttachments();
          case "addRow":return this.addRow();
          default:throw Error("Unknown repeating section method.");
        }
      }
      connectedCallback(){
        super.connectedCallback();
        // An inner marker is a template. Its owning row creates the live editors.
        this._rowTemplate=nestedTemplate(this);
        if(this._rows||this._timer||this._rowTemplate)return;
        const root=this.shadowRoot||this.attachShadow({mode:"open"});
        const status=document.createElement("div");
        status.setAttribute("role","status");
        root.append(status);
        this._status=status;
        status.tabIndex=-1;
        if(typeof installSaveGuard==="function")installSaveGuard(this);
        starterLoadStyles(this,root).catch(()=>{});
        let tries=0;
        const start=()=>{
          this._timer=null;
          if(!this.isConnected)return;
          try{
            if(window._runtimeIsRendering!==false)throw Error("Waiting for K2");startRepeater(this);
            this.dispatchEvent(new Event("Rendered"));
          }catch(e){
            if(++tries<25)this._timer=setTimeout(start,120);
            else {status.setAttribute("role","alert");status.textContent="Repeater unavailable. "+e.message;}
          }
        };
        this._timer=setTimeout(start,200);this.dispatchEvent(new Event("Rendered"));
      }
      disconnectedCallback(){
        clearTimeout(this._timer);this._timer=null;
        this._releaseSummaries?.();
        this._guard?.abort();this._guard=null;this.validate=null;this._listeners?.abort();clearTimeout(this._flush);this.redraw=null;this._rows?.destroy();this._rows=null;
        this._status?.remove();
        if(this.id){
          const tip=this.ownerDocument.getElementById(this.id+"_Tooltip");
          if(tip?.matches(".tooltip.validation"))tip.remove();
        }
        super.disconnectedCallback();
      }
      attributeChangedCallback(name,oldValue,newValue){
        super.attributeChangedCallback(name,oldValue,newValue);
        const prop={rowschema:"RowSchema",savebuttons:"SaveButtons",value:"Value",width:"Width",height:"Height",isvisible:"IsVisible",isenabled:"IsEnabled",isreadonly:"IsReadOnly",tabindex:"TabIndex"}[name];
        if(prop)this[prop]=newValue;
      }
    });
  }
const node=(n,t)=>{const el=document.createElement(n);if(t!=null)el.textContent=t;return el};
