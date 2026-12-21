// SPDX-License-Identifier: GPL-3.0-only
// Form and View groups both use the full instance-prefixed control ID.
// Keep the template's position so teardown restores the original K2 XML.
function rowValidationGroups(controller, ids){
  const slots=Array.from(controller.querySelectorAll("ValidationGroupControls > ValidationGroupControl"))
    .filter(node=>ids.has(node.getAttribute("ControlID")))
    .map(template=>{
      if(template.children.length)throw Error("Conditional validation group members are not supported in repeating rows.");
      return {template,slot:controller.createComment("repeating field")};
    });
  return {
    start(){
      for(const {template,slot} of slots)template.replaceWith(slot);
    },
    attach(row,copy){
      row.members=[];
      for(const {template,slot} of slots){
        const member=copy(template);
        slot.before(member);
        row.members.push(member);
      }
    },
    restore(){
      for(const {template,slot} of slots)slot.replaceWith(template);
    }
  };
}
