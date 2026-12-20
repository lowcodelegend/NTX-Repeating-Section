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

      connectedCallback(){
        super.connectedCallback();
        if(this._rows || this._timer)return;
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
