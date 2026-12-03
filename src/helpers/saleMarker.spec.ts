import {describe,expect,it} from 'vitest';
import {saleMarker} from './saleMarker';

const nameOf=new Map([['otra@example.com','Otra admin']]);

describe('saleMarker (smoke 3 m1)',()=>{
 it('says nothing when the seller marked her own sale or the marker is unknown',()=>{
  expect(saleMarker({markedByEmail:'seller@example.com',sellerEmail:'Seller@example.com',viewerEmail:'admin@example.com',nameOf})).toEqual({});
  expect(saleMarker({markedByEmail:null,sellerEmail:'seller@example.com',viewerEmail:'admin@example.com',nameOf})).toEqual({});
 });
 it('tells the viewer she marked it, or who did',()=>{
  expect(saleMarker({markedByEmail:'admin@example.com',sellerEmail:'seller@example.com',viewerEmail:'ADMIN@example.com',nameOf})).toEqual({markedByMe:true});
  expect(saleMarker({markedByEmail:'otra@example.com',sellerEmail:'seller@example.com',viewerEmail:'admin@example.com',nameOf})).toEqual({markedByName:'Otra admin'});
  expect(saleMarker({markedByEmail:'gone@example.com',sellerEmail:'seller@example.com',viewerEmail:'admin@example.com',nameOf})).toEqual({markedByName:'Otro usuario'});
 });
});
