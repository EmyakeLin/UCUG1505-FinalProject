import * as T from 'three';

// The inner edge of the stone setting follows the same rectangle as the
// residents' navigation. The stones themselves sit on the outside of it.
export function addFieldBoundary(scene,bounds,stoneGeometry,random){
  const {minX,maxX,minZ,maxZ}=bounds;
  const corners=[[minX,minZ],[maxX,minZ],[maxX,maxZ],[minX,maxZ]];
  const bed=[],stones=[];
  for(let side=0;side<4;side++){
    const [x,z]=corners[side],[endX,endZ]=corners[(side+1)%4];
    const length=Math.hypot(endX-x,endZ-z);
    const dx=(endX-x)/length,dz=(endZ-z)/length,nx=dz,nz=-dx;
    const count=Math.ceil(length/.7);
    for(let j=0;j<count;j++){
      const along=j*length/count;
      const px=x+dx*along,pz=z+dz*along;
      const width=.35+.06*random();
      // Miter the shoulder at each corner to keep the earthen strip continuous.
      const mx=nx-(j===0?dx:0),mz=nz-(j===0?dz:0);
      bed.push(px,.012,pz,px+width*mx,.012,pz+width*mz);
      const offset=along+(length/count)*(.44+.12*random());
      stones.push({x:x+dx*offset+nx*.21,z:z+dz*offset+nz*.21,
        yaw:Math.atan2(-dz,dx)+(random()-.5)*.24,
        long:.25+.09*random(),wide:.12+.045*random(),height:.07+.055*random()});
    }
    stones.push({x:x+(nx-dx)*.19,z:z+(nz-dz)*.19,yaw:random()*Math.PI,
      long:.23,wide:.23,height:.17});
  }
  const indices=[],pairs=bed.length/6;
  for(let i=0;i<pairs;i++){
    const inside=i*2,outside=inside+1,next=((i+1)%pairs)*2;
    indices.push(inside,next,outside,outside,next,next+1);
  }
  const ground=new T.BufferGeometry();
  ground.setAttribute('position',new T.Float32BufferAttribute(bed,3));
  ground.setIndex(indices);ground.computeVertexNormals();
  const shoulder=new T.Mesh(ground,new T.MeshStandardMaterial({color:0x83694d,roughness:1}));
  shoulder.name='活动范围 · 石界土床';scene.add(shoulder);

  const palette=[0x8d8873,0xa49a81,0x948b77,0xb6a991,0x929381];
  const rim=new T.InstancedMesh(stoneGeometry,new T.MeshStandardMaterial({roughness:.98,flatShading:true}),stones.length);
  const stamp=new T.Object3D(),color=new T.Color();
  stones.forEach((s,i)=>{
    stamp.position.set(s.x,.015+s.height*.44,s.z);
    stamp.scale.set(s.long,s.height,s.wide);
    stamp.rotation.set((random()-.5)*.18,s.yaw,(random()-.5)*.14);
    stamp.updateMatrix();rim.setMatrixAt(i,stamp.matrix);
    rim.setColorAt(i,color.setHex(palette[Math.floor(random()*palette.length)]));
  });
  rim.name='活动范围 · 界石';scene.add(rim);
}
